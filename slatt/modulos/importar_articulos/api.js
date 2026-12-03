"use strict";
/*
 * Módulo ACTUALIZAR ARTÍCULOS DESDE EXCEL
 *
 * Se sube un Excel (o CSV) con código, nombre, costo, precio y stock. Primero se
 * muestra qué va a cambiar y recién después se aplica.
 *
 *   GET  /api/slatt/importar_articulos/plantilla   Excel con los artículos actuales, para completar
 *   POST /api/slatt/importar_articulos/vista-previa { archivo (base64), nombre }
 *   POST /api/slatt/importar_articulos/aplicar      { cambios: [{ id, precio, costo, stock }], nota }
 *
 * Cada fila se busca por código (SKU); si no tiene código, por nombre exacto.
 * Una celda vacía no cambia nada. Los cambios de stock quedan en los movimientos
 * de stock del artículo, como cualquier ajuste de Posnic.
 * Los artículos que no existen se devuelven aparte: la pantalla los crea con el
 * importador de Posnic (items/itemsImport) si el usuario lo pide.
 */

// Nombres de columna aceptados (sin tildes ni mayúsculas).
const COLUMNAS = {
  codigo: [
    "codigo",
    "cod",
    "sku",
    "codigo de barras",
    "id",
    "articulo",
    "cod articulo",
    "codigo articulo",
    "itemid",
  ],
  nombre: [
    "nombre",
    "producto",
    "descripcion",
    "detalle",
    "modelo",
    "nombre del producto",
  ],
  categoria: ["categoria", "rubro", "tipo"],
  costo: [
    "costo",
    "precio costo",
    "precio de costo",
    "costo unitario",
    "compra",
    "precio compra",
    "precio de compra",
  ],
  precio: [
    "precio",
    "precio venta",
    "precio de venta",
    "venta",
    "pvp",
    "precio final",
    "precio lista",
    "precio de lista",
  ],
  stock: [
    "stock",
    "cantidad",
    "existencia",
    "unidades",
    "stock actual",
    "cant",
  ],
};

const normal = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/* Número escrito como en Argentina o como sale de Excel: 1.234,56 · 1234,56 · $ 1234 · 1234.5 */
function numero(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "object" && v.result !== undefined) return numero(v.result); // celda con fórmula
  let s = String(v).replace(/[$\s]|ARS|USD/gi, "");
  if (!s) return null;
  if (s.includes(",") && s.includes("."))
    s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
const redondear = (n) => Math.round(n * 100) / 100;

function textoCelda(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if (v.text !== undefined) return String(v.text);
    if (v.result !== undefined) return String(v.result);
  }
  return String(v).trim();
}

/* Lee la primera hoja (o un CSV) y devuelve filas como arrays de valores. */
async function leerFilas(ExcelJS, buffer, nombre) {
  if (/\.csv$/i.test(nombre || "")) {
    const texto = buffer.toString("utf8").replace(/^﻿/, "");
    const sep =
      (texto.split("\n")[0].match(/;/g) || []).length >
      (texto.split("\n")[0].match(/,/g) || []).length
        ? ";"
        : ",";
    return texto
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => {
        const celdas = [];
        let actual = "";
        let comillas = false;
        for (const c of l) {
          if (c === '"') comillas = !comillas;
          else if (c === sep && !comillas) {
            celdas.push(actual);
            actual = "";
          } else actual += c;
        }
        celdas.push(actual);
        return celdas.map((x) => x.trim());
      });
  }
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  const hoja =
    libro.worksheets.find((h) => h.actualRowCount > 0) || libro.worksheets[0];
  if (!hoja) return [];
  const filas = [];
  hoja.eachRow({ includeEmpty: false }, (row) => {
    const valores = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      valores[col - 1] = cell.value;
    });
    filas.push(valores);
  });
  return filas;
}

/* Busca la fila de títulos (en las primeras 15) y a qué columna va cada dato. */
function detectarColumnas(filas) {
  for (let i = 0; i < Math.min(filas.length, 15); i++) {
    const mapa = {};
    (filas[i] || []).forEach((v, col) => {
      const t = normal(textoCelda(v));
      if (!t) return;
      for (const [campo, nombres] of Object.entries(COLUMNAS)) {
        if (mapa[campo] === undefined && nombres.includes(t)) mapa[campo] = col;
      }
    });
    const datos = ["costo", "precio", "stock"].filter(
      (c) => mapa[c] !== undefined,
    ).length;
    if ((mapa.codigo !== undefined || mapa.nombre !== undefined) && datos > 0) {
      return { fila: i, mapa };
    }
  }
  return null;
}

module.exports = function importarArticulos({
  express,
  protect,
  BaseModel,
  ObjectId,
  ExcelJS,
  StockLogsRepository,
}) {
  const router = express.Router();
  router.use(protect);
  const ok = (res, data, message = "") =>
    res.json({ type: "success", message, data });
  const error = (res, status, message, data = null) =>
    res.status(status).json({ type: "error", message, data });

  const puede = (req) => {
    const u = req.user || {};
    return (
      ["super_admin", "admin"].includes(u.usertype) ||
      u.access?.item?.write === true
    );
  };
  const sucursal = (req) => {
    const b =
      req.tenantContext?.branchId ||
      (Array.isArray(req.user?.branch_access) &&
        req.user.branch_access[0]?.branch_id);
    return b ? String(b) : null;
  };
  const filtroArticulos = (req) => {
    const f = { del_status: { $nin: [1, "1", true] } };
    const b = sucursal(req);
    if (b && ObjectId.isValid(b)) f.branch_id = { $in: [new ObjectId(b), b] };
    return f;
  };

  router.use((req, res, next) =>
    puede(req)
      ? next()
      : error(res, 403, "No tenés permiso para modificar artículos."),
  );

  // ---------------------------------------------------------------- plantilla
  router.get("/plantilla", async (req, res) => {
    const items = await (
      await BaseModel.getDb()
    )
      .collection("items")
      .find(filtroArticulos(req), {
        projection: {
          itemid: 1,
          name: 1,
          category_name: 1,
          company_price: 1,
          selling_price: 1,
          available_quantity: 1,
        },
      })
      .sort({ itemid: 1, name: 1 })
      .toArray();
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet("Artículos");
    hoja.columns = [
      { header: "Código", key: "codigo", width: 14 },
      { header: "Nombre", key: "nombre", width: 38 },
      { header: "Categoría", key: "categoria", width: 24 },
      {
        header: "Costo",
        key: "costo",
        width: 14,
        style: { numFmt: "#,##0.00" },
      },
      {
        header: "Precio",
        key: "precio",
        width: 14,
        style: { numFmt: "#,##0.00" },
      },
      { header: "Stock", key: "stock", width: 10 },
    ];
    hoja.getRow(1).font = { bold: true };
    for (const it of items) {
      hoja.addRow({
        codigo: it.itemid || "",
        nombre: it.name || "",
        categoria: it.category_name || "",
        costo: Number(it.company_price) || 0,
        precio: Number(it.selling_price) || 0,
        stock: Number(it.available_quantity) || 0,
      });
    }
    const buffer = await libro.xlsx.writeBuffer();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="articulos.xlsx"',
    );
    res.send(Buffer.from(buffer));
  });

  // ------------------------------------------------------------- vista previa
  router.post("/vista-previa", async (req, res) => {
    const { archivo, nombre } = req.body || {};
    if (!archivo) return error(res, 400, "Elegí un archivo.");
    let filas;
    try {
      filas = await leerFilas(
        ExcelJS,
        Buffer.from(String(archivo), "base64"),
        nombre,
      );
    } catch (e) {
      return error(
        res,
        400,
        "No pude leer el archivo. Tiene que ser un Excel (.xlsx) o un CSV.",
      );
    }
    const cab = detectarColumnas(filas);
    if (!cab) {
      return error(
        res,
        400,
        "No encontré los títulos de las columnas. La primera fila tiene que decir Código (o Nombre) y al menos una de: Costo, Precio, Stock.",
      );
    }
    const { mapa } = cab;

    const items = await (
      await BaseModel.getDb()
    )
      .collection("items")
      .find(filtroArticulos(req), {
        projection: {
          itemid: 1,
          name: 1,
          category_name: 1,
          company_price: 1,
          selling_price: 1,
          available_quantity: 1,
        },
      })
      .toArray();
    const porCodigo = new Map();
    const porNombre = new Map();
    for (const it of items) {
      if (it.itemid) porCodigo.set(normal(it.itemid), it);
      if (it.name) porNombre.set(normal(it.name), it);
    }

    const resultado = [];
    const vistos = new Set();
    for (let i = cab.fila + 1; i < filas.length; i++) {
      const f = filas[i] || [];
      const celda = (campo) =>
        mapa[campo] === undefined ? undefined : f[mapa[campo]];
      const codigo = textoCelda(celda("codigo"));
      const nombreFila = textoCelda(celda("nombre"));
      if (!codigo && !nombreFila) continue; // fila vacía
      const fila = {
        fila: i + 1,
        codigo,
        nombre: nombreFila,
        categoria: textoCelda(celda("categoria")),
        errores: [],
      };
      for (const campo of ["costo", "precio", "stock"]) {
        const n = numero(celda(campo));
        if (Number.isNaN(n)) fila.errores.push(`${campo} no es un número`);
        else if (n !== null && n < 0 && campo !== "stock")
          fila.errores.push(`${campo} negativo`);
        else
          fila[campo] =
            n === null
              ? null
              : campo === "stock"
                ? Math.round(n)
                : redondear(n);
      }
      const it =
        (codigo && porCodigo.get(normal(codigo))) ||
        (nombreFila && porNombre.get(normal(nombreFila))) ||
        null;
      if (it) {
        if (vistos.has(String(it._id)))
          fila.errores.push("el artículo está repetido en el archivo");
        vistos.add(String(it._id));
        fila.id = String(it._id);
        fila.nombre = it.name;
        fila.codigo = it.itemid || codigo;
        fila.antes = {
          costo: Number(it.company_price) || 0,
          precio: Number(it.selling_price) || 0,
          stock: Number(it.available_quantity) || 0,
        };
        const cambia = ["costo", "precio", "stock"].some(
          (c) =>
            fila[c] !== null &&
            fila[c] !== undefined &&
            fila[c] !== fila.antes[c],
        );
        fila.estado = fila.errores.length
          ? "error"
          : cambia
            ? "cambia"
            : "igual";
      } else {
        if (!nombreFila)
          fila.errores.push("no existe y no tiene nombre para crearlo");
        fila.estado = fila.errores.length ? "error" : "nuevo";
      }
      resultado.push(fila);
    }

    const cuenta = (e) => resultado.filter((r) => r.estado === e).length;
    ok(res, {
      columnas: Object.keys(mapa),
      filas: resultado,
      resumen: {
        cambia: cuenta("cambia"),
        igual: cuenta("igual"),
        nuevo: cuenta("nuevo"),
        error: cuenta("error"),
      },
    });
  });

  // ------------------------------------------------------------------ aplicar
  router.post("/aplicar", async (req, res) => {
    const cambios = Array.isArray(req.body?.cambios)
      ? req.body.cambios.slice(0, 5000)
      : [];
    const nota = String(req.body?.nota || "Actualización desde Excel").slice(
      0,
      200,
    );
    if (!cambios.length) return error(res, 400, "No hay cambios para aplicar.");
    const db = await BaseModel.getDb();
    const col = db.collection("items");
    const u = req.user || {};
    const ahora = new Date();
    const b = sucursal(req);
    const branch =
      b && ObjectId.isValid(b)
        ? await db.collection("branches").findOne({ _id: new ObjectId(b) })
        : null;
    const conSaldos = branch?.stock_management_log !== false;
    const logs = new StockLogsRepository();
    let actualizados = 0;
    let movimientos = 0;

    for (const c of cambios) {
      if (!c || !ObjectId.isValid(String(c.id))) continue;
      const it = await col.findOne({
        _id: new ObjectId(String(c.id)),
        ...filtroArticulos(req),
      });
      if (!it) continue;
      const set = {};
      const costo = numero(c.costo);
      const precio = numero(c.precio);
      const stock = numero(c.stock);
      if (costo !== null && Number.isFinite(costo) && costo >= 0)
        set.company_price = redondear(costo);
      if (precio !== null && Number.isFinite(precio) && precio >= 0) {
        set.selling_price = redondear(precio);
        set.mrp_price = redondear(precio);
      }
      const stockAntes = Number(it.available_quantity) || 0;
      if (stock !== null && Number.isFinite(stock))
        set.available_quantity = Math.round(stock);
      if (!Object.keys(set).length) continue;
      set.updated_date = ahora;
      set.updated_by = u.username || "";
      set.updated_by_id = u._id || null;
      await col.updateOne({ _id: it._id }, { $set: set });
      actualizados++;

      if (
        set.available_quantity !== undefined &&
        set.available_quantity !== stockAntes &&
        it.track_inventory !== false
      ) {
        const dif = set.available_quantity - stockAntes;
        await logs
          .createStockLog({
            stocklog: conSaldos,
            branch_id: it.branch_id,
            view_item_id: it._id,
            item_barcode_id: it.barcode_id,
            item_name: it.name,
            item_quantity: String(set.available_quantity),
            process: "Excel",
            reference: it.itemid || it.barcode_id || "",
            note: nota,
            date: ahora,
            action: "Add", // igual que el ajuste masivo de Posnic: el signo va en count
            opening_balance: String(stockAntes),
            closing_balance: String(set.available_quantity),
            count: dif > 0 ? String(dif) : "-" + String(Math.abs(dif)),
            changed_by_userid: u._id,
            changed_by: u.username,
          })
          .then(() => movimientos++)
          .catch((e) =>
            console.error(
              "[slatt] importar_articulos: movimiento de stock",
              e.message,
            ),
          );
      }
    }
    ok(
      res,
      { actualizados, movimientos },
      `${actualizados} artículos actualizados.`,
    );
  });

  return router;
};

module.exports._numero = numero; // para pruebas
