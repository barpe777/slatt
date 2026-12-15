"use strict";
/*
 * Módulo PRENDAS (API).  Rutas bajo /api/slatt/prendas
 *
 * Para comercios de ropa y lencería: un ARTÍCULO (el código que anotan, por
 * ejemplo "1879") viene en varios TALLES y COLORES. Cada combinación es un
 * artículo de Posnic aparte (su stock, su código), unidos como "familia" de
 * variantes de Posnic (variant_group_id), así la venta, el stock y los reportes
 * de Posnic siguen andando igual.
 *
 *   GET  /config                       marcas, talles y colores sugeridos, permisos
 *   GET  /articulos?q=                  lista de artículos con su stock total
 *   GET  /articulo?codigo=              un artículo con su grilla talle x color (+ el conjunto)
 *   POST /preparar   { articulos: [...] }   guarda los artículos y devuelve las filas
 *                                           nuevas para el importador de Posnic
 *   POST /vincular   { codigos: [...] }     une las filas recién importadas a su artículo
 *   POST /stock      { id, stock, nota }    cambia el stock de un talle/color
 *   POST /borrar     { codigo }             da de baja un artículo (solo admin)
 *   POST /marcas     { marcas: [{ nombre, desc_efectivo }] }   (solo admin)
 *   POST /lineas     { ids: [...] }         marca y % de efectivo de los renglones de una venta
 *   POST /importar/vista-previa { archivo (base64), nombre }   lista en Excel/CSV
 *
 * Datos propios:
 *   slatt_articulos  { local, branch_id, codigo, nombre, marca, tipo, precio, costo,
 *                      conjunto_con, grupo (= variant_group_id), talles, colores }
 *   slatt_estado     { _id: "marcas:<local>", lista: [{ nombre, desc_efectivo }] }
 *   items            + slatt_articulo, slatt_talle, slatt_color, slatt_marca
 *
 * Slatt no factura: esto es control interno de stock y ventas.
 */

const UNICO = "único";

const normal = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/* Parte de un código: "90 B" -> "90B", "Azul marino" -> "AZULMARINO". */
const trozo = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

const esUnico = (s) => !String(s || "").trim() || normal(s) === "unico" || normal(s) === "u";

const limpiar = (s, max = 80) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);

/* Talle tal como se escribe: "90b" -> "90B", "xl" -> "XL", "unico" -> "Único". */
function talleLindo(t) {
  const s = limpiar(t, 20);
  if (esUnico(s)) return "Único";
  return s.toUpperCase().replace(/\s+/g, "");
}
/* Color con mayúscula inicial: "NEGRO" -> "Negro". */
function colorLindo(c) {
  const s = limpiar(c, 30);
  if (esUnico(s)) return "Único";
  return s.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase());
}

function codigoArticulo(c) {
  return limpiar(c, 30).toUpperCase().replace(/\s+/g, "");
}

/* Código (SKU) de cada talle/color: 1879-90B-NEGRO. Lo "único" no se escribe. */
function codigoVariante(codigo, talle, color) {
  const partes = [codigo];
  if (!esUnico(talle)) partes.push(trozo(talle));
  if (!esUnico(color)) partes.push(trozo(color));
  return partes.join("-");
}

function nombreVariante(a, talle, color) {
  let n = `${a.codigo} ${a.nombre || a.tipo || ""}`.trim();
  if (a.marca && !normal(n).includes(normal(a.marca))) n += " " + a.marca;
  const extra = [];
  if (!esUnico(talle)) extra.push("T." + talle);
  if (!esUnico(color)) extra.push(color);
  return limpiar(extra.length ? `${n} · ${extra.join(" · ")}` : n, 150);
}

/* Número escrito como en Argentina o como sale de Excel: 1.234,56 · 1234,56 · $ 1234 · 1234.5 */
function numero(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  let s = String(v).replace(/[$\s]/g, "").trim();
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}
const redondear = (n) => Math.round(n * 100) / 100;

/* Talles en el orden del mostrador: 80A 80B ... 85A, después S M L XL, números. */
const LETRAS = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "4XL", "5XL"];
function ordenTalle(t) {
  const s = String(t || "").toUpperCase();
  if (s === "ÚNICO" || s === "UNICO") return [0, 0, ""];
  const copa = /^(\d{2,3})([A-H]{1,2})$/.exec(s);
  if (copa) return [1, Number(copa[1]), copa[2]];
  const i = LETRAS.indexOf(s);
  if (i !== -1) return [2, i, ""];
  if (/^\d+$/.test(s)) return [3, Number(s), ""];
  return [4, 0, s];
}
function compararTalles(a, b) {
  const x = ordenTalle(a);
  const y = ordenTalle(b);
  for (let i = 0; i < 3; i++) {
    if (x[i] < y[i]) return -1;
    if (x[i] > y[i]) return 1;
  }
  return 0;
}

/* ---- lista en Excel/CSV ---- */
const COLUMNAS = {
  codigo: ["articulo", "art", "codigo", "cod", "codigo articulo", "modelo", "nro", "numero"],
  nombre: ["descripcion", "nombre", "detalle", "producto", "prenda"],
  marca: ["marca", "fabrica", "proveedor"],
  tipo: ["tipo", "categoria", "rubro"],
  talle: ["talle", "talles", "medida", "t"],
  color: ["color", "colores", "c"],
  stock: ["stock", "cantidad", "cant", "unidades"],
  precio: ["precio", "precio venta", "venta", "pvp", "precio lista", "lista"],
  costo: ["costo", "precio costo", "compra"],
  barras: ["codigo de barras", "barras", "ean", "cod barras"],
};

function detectarColumnas(filas) {
  for (let i = 0; i < Math.min(filas.length, 10); i++) {
    const mapa = {};
    (filas[i] || []).forEach((celda, j) => {
      const n = normal(celda).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      for (const [campo, nombres] of Object.entries(COLUMNAS)) {
        if (mapa[campo] === undefined && nombres.includes(n)) mapa[campo] = j;
      }
    });
    if (mapa.codigo !== undefined && (mapa.talle !== undefined || mapa.color !== undefined || mapa.stock !== undefined))
      return { fila: i, mapa };
  }
  return null;
}

async function leerFilas(ExcelJS, buffer, nombre) {
  const libro = new ExcelJS.Workbook();
  if (/\.csv$/i.test(nombre || "")) {
    const texto = buffer.toString("utf8").replace(/^﻿/, "");
    const sep = (texto.split("\n")[0].match(/;/g) || []).length > (texto.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
    return texto
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => {
        const out = [];
        let cur = "";
        let q = false;
        for (let k = 0; k < l.length; k++) {
          const ch = l[k];
          if (ch === '"') {
            if (q && l[k + 1] === '"') {
              cur += '"';
              k++;
            } else q = !q;
          } else if (ch === sep && !q) {
            out.push(cur);
            cur = "";
          } else cur += ch;
        }
        out.push(cur);
        return out.map((s) => s.trim());
      });
  }
  await libro.xlsx.load(buffer);
  const hoja = libro.worksheets[0];
  const filas = [];
  hoja.eachRow({ includeEmpty: false }, (row) => {
    const f = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      let v = cell.value;
      if (v && typeof v === "object") v = v.result !== undefined ? v.result : v.text !== undefined ? v.text : v.richText ? v.richText.map((r) => r.text).join("") : String(v);
      f[col - 1] = v;
    });
    filas.push(f);
  });
  return filas;
}

/* "90B, 95B" o "S-M-L" en una celda: varios talles. "85 a 100" no se expande. */
function partirLista(v) {
  return String(v == null ? "" : v)
    .split(/[,;/|]+|\s+-\s+|\s{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
}

module.exports = function prendas({ express, protect, BaseModel, ObjectId, ExcelJS, StockLogsRepository, local }) {
  const router = express.Router();
  router.use(protect);
  const ok = (res, data, message = "") => res.json({ type: "success", message, data });
  const error = (res, status, message, data = null) => res.status(status).json({ type: "error", message, data });

  const conf = local.prendas || {};
  const esAdmin = (u) => ["super_admin", "admin"].includes(String((u && u.usertype) || "").toLowerCase());
  const puedeEditar = (u) => esAdmin(u) || (u && u.access && u.access.item && u.access.item.write === true);

  const sucursal = (req) => {
    const b = req.tenantContext?.branchId || (Array.isArray(req.user?.branch_access) && req.user.branch_access[0]?.branch_id);
    return b ? String(b) : null;
  };
  const filtroSucursal = (req) => {
    const b = sucursal(req);
    return b && ObjectId.isValid(b) ? { branch_id: { $in: [new ObjectId(b), b] } } : {};
  };
  const vivos = (req) => ({ del_status: { $nin: [1, "1", true] }, ...filtroSucursal(req) });
  const db = () => BaseModel.getDb();
  const colArticulos = async () => (await db()).collection("slatt_articulos");
  const colItems = async () => (await db()).collection("items");

  async function marcas() {
    const e = await (await db()).collection("slatt_estado").findOne({ _id: "marcas:" + local.id });
    const lista = e && Array.isArray(e.lista) ? e.lista : conf.marcas || [];
    return lista.map((m) => ({ nombre: limpiar(m.nombre, 40), desc_efectivo: Number(m.desc_efectivo) || 0 }));
  }
  async function descuentoDe(marca) {
    const m = (await marcas()).find((x) => normal(x.nombre) === normal(marca));
    return m ? m.desc_efectivo : 0;
  }

  const PROY_ITEM = {
    name: 1,
    itemid: 1,
    barcode_id: 1,
    selling_price: 1,
    company_price: 1,
    available_quantity: 1,
    track_inventory: 1,
    category_name: 1,
    slatt_articulo: 1,
    slatt_talle: 1,
    slatt_color: 1,
    slatt_marca: 1,
    variant_group_id: 1,
  };

  async function variantesDe(req, articulo) {
    const items = await (await colItems())
      .find({ ...vivos(req), slatt_articulo: articulo.codigo }, { projection: PROY_ITEM })
      .toArray();
    return items
      .map((it) => ({
        id: String(it._id),
        itemid: it.itemid || "",
        nombre: it.name || "",
        talle: it.slatt_talle || "Único",
        color: it.slatt_color || "Único",
        stock: Number(it.available_quantity) || 0,
        precio: Number(it.selling_price) || 0,
        barras: it.barcode_id || "",
      }))
      .sort((a, b) => compararTalles(a.talle, b.talle) || a.color.localeCompare(b.color, "es"));
  }

  async function articuloCompleto(req, codigo) {
    const col = await colArticulos();
    const a = await col.findOne({ local: local.id, codigo: codigoArticulo(codigo), ...filtroSucursal(req) });
    if (!a) return null;
    const variantes = await variantesDe(req, a);
    const desc = await descuentoDe(a.marca);
    const salida = {
      codigo: a.codigo,
      nombre: a.nombre || "",
      marca: a.marca || "",
      tipo: a.tipo || "",
      precio: Number(a.precio) || 0,
      costo: esAdmin(req.user) ? Number(a.costo) || 0 : undefined,
      conjunto_con: a.conjunto_con || "",
      desc_efectivo: desc,
      precio_efectivo: desc ? redondear((Number(a.precio) || 0) * (1 - desc / 100)) : null,
      talles: [...new Set([...(a.talles || []), ...variantes.map((v) => v.talle)])].sort(compararTalles),
      colores: [...new Set([...(a.colores || []), ...variantes.map((v) => v.color)])],
      variantes,
      stock_total: variantes.reduce((s, v) => s + v.stock, 0),
    };
    return salida;
  }

  // ------------------------------------------------------------------ config
  router.get("/config", async (req, res) => {
    ok(res, {
      marcas: await marcas(),
      tipos: local.categorias || [],
      talles: conf.talles || {},
      colores: conf.colores || [],
      puede_editar: !!puedeEditar(req.user),
      admin: esAdmin(req.user),
    });
  });

  // ---------------------------------------------------------------- listado
  router.get("/articulos", async (req, res) => {
    try {
      const q = limpiar(req.query.q, 60);
      const filtro = { local: local.id, ...filtroSucursal(req) };
      if (q) {
        const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        const pref = new RegExp("^" + codigoArticulo(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        filtro.$or = [{ codigo: pref }, { nombre: rx }, { marca: rx }, { tipo: rx }];
      }
      if (req.query.tipo) filtro.tipo = limpiar(req.query.tipo, 40);
      const lista = await (await colArticulos())
        .find(filtro)
        .sort({ codigo: 1 })
        .limit(Math.min(Number(req.query.limite) || 300, 2000))
        .toArray();
      const codigos = lista.map((a) => a.codigo);
      const stock = await (await colItems())
        .aggregate([
          { $match: { ...vivos(req), slatt_articulo: { $in: codigos } } },
          {
            $group: {
              _id: "$slatt_articulo",
              stock: { $sum: { $convert: { input: "$available_quantity", to: "double", onError: 0, onNull: 0 } } },
              variantes: { $sum: 1 },
            },
          },
        ])
        .toArray();
      const porCodigo = new Map(stock.map((s) => [s._id, s]));
      ok(
        res,
        lista
          .map((a) => ({
            codigo: a.codigo,
            nombre: a.nombre || "",
            marca: a.marca || "",
            tipo: a.tipo || "",
            precio: Number(a.precio) || 0,
            stock: (porCodigo.get(a.codigo) || {}).stock || 0,
            variantes: (porCodigo.get(a.codigo) || {}).variantes || 0,
          }))
          .sort((x, y) => {
            // Primero el código exacto, después los números en orden (2 antes que 10).
            const qq = codigoArticulo(q);
            if (qq && (x.codigo === qq) !== (y.codigo === qq)) return x.codigo === qq ? -1 : 1;
            return x.codigo.localeCompare(y.codigo, "es", { numeric: true });
          }),
      );
    } catch (e) {
      console.error("[slatt] prendas/articulos:", e);
      error(res, 500, "No pude traer los artículos: " + e.message);
    }
  });

  router.get("/articulo", async (req, res) => {
    try {
      const a = await articuloCompleto(req, req.query.codigo);
      if (!a) return error(res, 404, "No existe el artículo " + limpiar(req.query.codigo, 30) + ".");
      if (a.conjunto_con) a.conjunto = await articuloCompleto(req, a.conjunto_con);
      ok(res, a);
    } catch (e) {
      console.error("[slatt] prendas/articulo:", e);
      error(res, 500, "No pude traer el artículo: " + e.message);
    }
  });

  // ------------------------------------------------------ guardar artículos
  /*
   * Recibe artículos con sus celdas (talle, color, stock, barras). Guarda los
   * datos del artículo, actualiza nombre/precio/stock de los talles y colores que
   * ya existen y devuelve las filas de los que faltan, para que la pantalla las
   * mande al importador de Posnic (items/itemsImport). Después /vincular las une.
   */
  router.post("/preparar", async (req, res) => {
    if (!puedeEditar(req.user)) return error(res, 403, "No tenés permiso para cargar artículos.");
    const entrada = Array.isArray(req.body?.articulos) ? req.body.articulos.slice(0, 3000) : [];
    if (!entrada.length) return error(res, 400, "No hay artículos para guardar.");
    try {
      const cA = await colArticulos();
      const cI = await colItems();
      const u = req.user || {};
      const ahora = new Date();
      const b = sucursal(req);
      const bid = b && ObjectId.isValid(b) ? new ObjectId(b) : b;
      const errores = [];
      const nuevas = [];
      let actualizados = 0;
      const logs = new StockLogsRepository();
      const sinRepetir = new Set();

      for (const [i, raw] of entrada.entries()) {
        const codigo = codigoArticulo(raw && raw.codigo);
        const donde = codigo ? `Artículo ${codigo}` : `Artículo ${i + 1}`;
        if (!codigo) {
          errores.push(donde + ": falta el código.");
          continue;
        }
        if (sinRepetir.has(codigo)) {
          errores.push(donde + ": está dos veces.");
          continue;
        }
        sinRepetir.add(codigo);
        const precio = numero(raw.precio);
        const costo = numero(raw.costo);
        if (Number.isNaN(precio) || (precio !== null && precio < 0)) {
          errores.push(donde + ": el precio no es un número.");
          continue;
        }
        const previo = await cA.findOne({ local: local.id, codigo, ...filtroSucursal(req) });
        const a = {
          codigo,
          nombre: limpiar(raw.nombre !== undefined ? raw.nombre : previo?.nombre, 60),
          marca: limpiar(raw.marca !== undefined ? raw.marca : previo?.marca, 40),
          tipo: limpiar(raw.tipo !== undefined ? raw.tipo : previo?.tipo, 40) || "Otro",
          precio: precio !== null ? redondear(precio) : Number(previo?.precio) || 0,
          costo: costo !== null && !Number.isNaN(costo) ? redondear(costo) : Number(previo?.costo) || 0,
          conjunto_con:
            raw.conjunto_con !== undefined ? codigoArticulo(raw.conjunto_con) : previo?.conjunto_con || "",
        };
        if (a.conjunto_con === codigo) a.conjunto_con = "";

        // Celdas: talle x color, sin repetir.
        const celdas = [];
        const vistas = new Set();
        for (const c of Array.isArray(raw.celdas) ? raw.celdas.slice(0, 400) : []) {
          const talle = talleLindo(c && c.talle);
          const color = colorLindo(c && c.color);
          const clave = codigoVariante(codigo, talle, color);
          if (vistas.has(clave)) continue;
          vistas.add(clave);
          const stock = numero(c.stock);
          celdas.push({
            talle,
            color,
            itemid: clave,
            stock: stock === null || Number.isNaN(stock) ? null : Math.round(stock),
            barras: limpiar(c.barras, 40).replace(/\s/g, ""),
          });
        }
        if (!previo && !celdas.length) celdas.push({ talle: "Único", color: "Único", itemid: codigo, stock: 0, barras: "" });

        const grupo = previo?.grupo || new ObjectId();
        await cA.updateOne(
          { local: local.id, codigo, ...filtroSucursal(req) },
          {
            $set: {
              ...a,
              branch_id: bid,
              grupo,
              actualizado: ahora,
              actualizado_por: u.username || "",
            },
            $addToSet: {
              talles: { $each: celdas.map((c) => c.talle) },
              colores: { $each: celdas.map((c) => c.color) },
            },
            $setOnInsert: { local: local.id, creado: ahora, creado_por: u.username || "" },
          },
          { upsert: true },
        );

        // Lo que ya existe: nombre y precio para todos; stock si vino.
        const existentes = await cI
          .find({ ...vivos(req), slatt_articulo: codigo }, { projection: PROY_ITEM })
          .toArray();
        const porItemid = new Map(existentes.map((it) => [String(it.itemid || "").toUpperCase(), it]));
        for (const it of existentes) {
          const talle = it.slatt_talle || "Único";
          const color = it.slatt_color || "Único";
          const celda = celdas.find((c) => c.itemid === String(it.itemid || "").toUpperCase());
          const set = {
            name: nombreVariante(a, talle, color),
            selling_price: a.precio,
            mrp_price: a.precio,
            category_name: a.tipo,
            slatt_marca: a.marca,
          };
          if (a.costo) set.company_price = a.costo;
          if (celda && celda.barras) set.barcode_id = celda.barras;
          const antes = Number(it.available_quantity) || 0;
          if (celda && celda.stock !== null && celda.stock !== antes) set.available_quantity = celda.stock;
          set.updated_date = ahora;
          set.updated_by = u.username || "";
          await cI.updateOne({ _id: it._id }, { $set: set });
          actualizados++;
          if (set.available_quantity !== undefined && it.track_inventory !== false) {
            await registrarStock(logs, it, antes, set.available_quantity, "Carga de artículos", u, ahora);
          }
        }

        // Lo que falta: filas para el importador de Posnic.
        for (const c of celdas) {
          if (porItemid.has(c.itemid)) continue;
          nuevas.push({
            name: nombreVariante(a, c.talle, c.color),
            itemid: c.itemid,
            barcode_id: c.barras || "",
            category_name: a.tipo,
            discount_amount: 0,
            discount_percentage: 0,
            tax: 0,
            tax_type: "inclusive",
            mrp_price: a.precio,
            company_price: a.costo || 0,
            selling_price: a.precio,
            available_quantity: c.stock || 0,
            unit: "qty",
            sort_order: nuevas.length + 1,
          });
        }
      }
      ok(res, { nuevas, actualizados, errores });
    } catch (e) {
      console.error("[slatt] prendas/preparar:", e);
      error(res, 500, "No pude guardar: " + e.message);
    }
  });

  async function registrarStock(logs, it, antes, despues, nota, u, ahora) {
    const dif = despues - antes;
    if (!dif) return;
    await logs
      .createStockLog({
        stocklog: true,
        branch_id: it.branch_id,
        view_item_id: it._id,
        item_barcode_id: it.barcode_id,
        item_name: it.name,
        item_quantity: String(despues),
        process: "Ajuste",
        reference: it.itemid || it.barcode_id || "",
        note: nota,
        date: ahora,
        action: "Add", // igual que el ajuste de Posnic: el signo va en count
        opening_balance: String(antes),
        closing_balance: String(despues),
        count: dif > 0 ? String(dif) : "-" + String(Math.abs(dif)),
        changed_by_userid: u._id,
        changed_by: u.username,
      })
      .catch((e) => console.error("[slatt] prendas: movimiento de stock", e.message));
  }

  /* Une los artículos de Posnic recién importados con su artículo de Slatt. */
  router.post("/vincular", async (req, res) => {
    if (!puedeEditar(req.user)) return error(res, 403, "No tenés permiso para cargar artículos.");
    const codigos = (Array.isArray(req.body?.codigos) ? req.body.codigos : []).map(codigoArticulo).filter(Boolean);
    try {
      const cA = await colArticulos();
      const cI = await colItems();
      let unidos = 0;
      for (const codigo of codigos.slice(0, 3000)) {
        const a = await cA.findOne({ local: local.id, codigo, ...filtroSucursal(req) });
        if (!a) continue;
        const rx = new RegExp("^" + codigo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(-|$)", "i");
        const items = await cI
          .find({ ...vivos(req), itemid: rx, slatt_articulo: { $exists: false } }, { projection: { itemid: 1 } })
          .toArray();
        for (const it of items) {
          // De qué talle y color es: se busca entre las combinaciones del artículo.
          let talle = "Único";
          let color = "Único";
          let hallado = false;
          for (const t of ["Único", ...(a.talles || [])]) {
            for (const c of ["Único", ...(a.colores || [])]) {
              if (codigoVariante(codigo, t, c) === String(it.itemid || "").toUpperCase()) {
                talle = t;
                color = c;
                hallado = true;
              }
            }
          }
          if (!hallado) continue;
          await cI.updateOne(
            { _id: it._id },
            {
              $set: {
                slatt_articulo: codigo,
                slatt_talle: talle,
                slatt_color: color,
                slatt_marca: a.marca || "",
                variant_group_id: a.grupo,
                variant_axis: "Talle / Color",
                variant_value: [talle, color].filter((x) => !esUnico(x)).join(" / ") || "Único",
                variant_parent_name: `${codigo} ${a.nombre || a.tipo || ""}`.trim(),
              },
            },
          );
          unidos++;
        }
      }
      ok(res, { unidos });
    } catch (e) {
      console.error("[slatt] prendas/vincular:", e);
      error(res, 500, "No pude unir los talles y colores: " + e.message);
    }
  });

  // ------------------------------------------------------------------ stock
  router.post("/stock", async (req, res) => {
    if (!puedeEditar(req.user)) return error(res, 403, "No tenés permiso para cambiar el stock.");
    const { id } = req.body || {};
    const stock = numero(req.body?.stock);
    if (!ObjectId.isValid(String(id))) return error(res, 400, "Falta el artículo.");
    if (stock === null || Number.isNaN(stock)) return error(res, 400, "El stock tiene que ser un número.");
    try {
      const cI = await colItems();
      const it = await cI.findOne({ _id: new ObjectId(String(id)), ...vivos(req) });
      if (!it) return error(res, 404, "No encontré ese talle/color.");
      const antes = Number(it.available_quantity) || 0;
      const despues = Math.round(stock);
      const u = req.user || {};
      const ahora = new Date();
      await cI.updateOne({ _id: it._id }, { $set: { available_quantity: despues, updated_date: ahora, updated_by: u.username || "" } });
      await registrarStock(new StockLogsRepository(), it, antes, despues, limpiar(req.body?.nota, 120) || "Ajuste desde talles y colores", u, ahora);
      ok(res, { id: String(it._id), stock: despues });
    } catch (e) {
      console.error("[slatt] prendas/stock:", e);
      error(res, 500, "No pude cambiar el stock: " + e.message);
    }
  });

  router.post("/borrar", async (req, res) => {
    if (!esAdmin(req.user)) return error(res, 403, "Solo la dueña puede borrar artículos.");
    const codigo = codigoArticulo(req.body?.codigo);
    if (!codigo) return error(res, 400, "Falta el código.");
    try {
      const ahora = new Date();
      const r = await (await colItems()).updateMany(
        { ...vivos(req), slatt_articulo: codigo },
        { $set: { del_status: 1, updated_date: ahora, updated_by: req.user?.username || "" } },
      );
      await (await colArticulos()).deleteOne({ local: local.id, codigo, ...filtroSucursal(req) });
      ok(res, { borrados: r.modifiedCount });
    } catch (e) {
      error(res, 500, "No pude borrar: " + e.message);
    }
  });

  // ------------------------------------------------------------------ marcas
  router.post("/marcas", async (req, res) => {
    if (!esAdmin(req.user)) return error(res, 403, "Solo la dueña cambia las marcas y el precio en efectivo.");
    const lista = (Array.isArray(req.body?.marcas) ? req.body.marcas : [])
      .map((m) => ({ nombre: limpiar(m && m.nombre, 40), desc_efectivo: numero(m && m.desc_efectivo) }))
      .filter((m) => m.nombre);
    for (const m of lista) {
      if (m.desc_efectivo === null) m.desc_efectivo = 0;
      if (Number.isNaN(m.desc_efectivo) || m.desc_efectivo < 0 || m.desc_efectivo > 90)
        return error(res, 400, `El descuento de ${m.nombre} tiene que ser un número entre 0 y 90.`);
    }
    const unicas = [];
    for (const m of lista) if (!unicas.some((x) => normal(x.nombre) === normal(m.nombre))) unicas.push(m);
    await (await db()).collection("slatt_estado").updateOne(
      { _id: "marcas:" + local.id },
      { $set: { lista: unicas, actualizado: new Date() } },
      { upsert: true },
    );
    ok(res, unicas);
  });

  /* Renglones de la venta -> marca y % de descuento en efectivo de cada uno. */
  router.post("/lineas", async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(String)
      .filter((x) => ObjectId.isValid(x))
      .slice(0, 300);
    if (!ids.length) return ok(res, {});
    const items = await (await colItems())
      .find({ _id: { $in: ids.map((x) => new ObjectId(x)) } }, { projection: { slatt_marca: 1, slatt_articulo: 1, selling_price: 1 } })
      .toArray();
    const ms = await marcas();
    const salida = {};
    for (const it of items) {
      const m = ms.find((x) => normal(x.nombre) === normal(it.slatt_marca));
      salida[String(it._id)] = {
        articulo: it.slatt_articulo || "",
        marca: it.slatt_marca || "",
        desc_efectivo: m ? m.desc_efectivo : 0,
      };
    }
    ok(res, salida);
  });

  // ------------------------------------------------------ importar la lista
  router.post("/importar/vista-previa", async (req, res) => {
    if (!puedeEditar(req.user)) return error(res, 403, "No tenés permiso para cargar artículos.");
    const { archivo, nombre } = req.body || {};
    if (!archivo) return error(res, 400, "Elegí un archivo.");
    let filas;
    try {
      filas = await leerFilas(ExcelJS, Buffer.from(String(archivo), "base64"), nombre);
    } catch (e) {
      return error(res, 400, "No pude leer el archivo. Tiene que ser un Excel (.xlsx) o un CSV.");
    }
    const cab = detectarColumnas(filas);
    if (!cab)
      return error(
        res,
        400,
        "No encontré los títulos. La primera fila tiene que decir Artículo y al menos Talle, Color o Stock (además puede tener Descripción, Marca, Tipo, Precio, Costo, Código de barras).",
      );
    const { mapa } = cab;
    const articulos = new Map();
    const errores = [];
    let ultimo = null;
    for (let i = cab.fila + 1; i < filas.length; i++) {
      const f = filas[i] || [];
      const celda = (c) => (mapa[c] === undefined ? undefined : f[mapa[c]]);
      let codigo = codigoArticulo(celda("codigo"));
      const vacia = !codigo && !limpiar(celda("talle")) && !limpiar(celda("color"));
      if (vacia) continue;
      // Una fila sin artículo sigue al de arriba (así anotan en papel).
      if (!codigo && ultimo) codigo = ultimo;
      if (!codigo) {
        errores.push(`Fila ${i + 1}: no tiene artículo.`);
        continue;
      }
      ultimo = codigo;
      const a = articulos.get(codigo) || {
        codigo,
        nombre: "",
        marca: "",
        tipo: "",
        precio: null,
        costo: null,
        celdas: [],
      };
      for (const c of ["nombre", "marca", "tipo"]) if (!a[c] && limpiar(celda(c))) a[c] = limpiar(celda(c), 60);
      for (const c of ["precio", "costo"]) {
        const n = numero(celda(c));
        if (Number.isNaN(n)) errores.push(`Fila ${i + 1}: ${c} no es un número.`);
        else if (n !== null && a[c] === null) a[c] = n;
      }
      const stock = numero(celda("stock"));
      if (Number.isNaN(stock)) errores.push(`Fila ${i + 1}: stock no es un número.`);
      const talles = partirLista(celda("talle"));
      const colores = partirLista(celda("color"));
      for (const t of talles.length ? talles : ["Único"])
        for (const c of colores.length ? colores : ["Único"])
          a.celdas.push({
            talle: t,
            color: c,
            // Con varios talles/colores en una fila, el stock es de cada uno.
            stock: Number.isNaN(stock) ? null : stock,
            barras: talles.length <= 1 && colores.length <= 1 ? limpiar(celda("barras"), 40) : "",
          });
      articulos.set(codigo, a);
    }
    // Tipo que coincide con una categoría del local (sin importar tildes).
    const tipos = local.categorias || [];
    for (const a of articulos.values()) {
      const t = tipos.find((x) => normal(x) === normal(a.tipo) || normal(x) + "s" === normal(a.tipo));
      a.tipo = t || a.tipo || "Otro";
    }
    const existentes = new Set(
      (await (await colArticulos()).find({ local: local.id, codigo: { $in: [...articulos.keys()] } }, { projection: { codigo: 1 } }).toArray()).map(
        (x) => x.codigo,
      ),
    );
    const lista = [...articulos.values()].map((a) => ({ ...a, existe: existentes.has(a.codigo) }));
    ok(res, {
      articulos: lista,
      errores,
      resumen: {
        articulos: lista.length,
        nuevos: lista.filter((a) => !a.existe).length,
        variantes: lista.reduce((s, a) => s + a.celdas.length, 0),
      },
    });
  });

  return router;
};

module.exports._interno = { codigoVariante, nombreVariante, talleLindo, colorLindo, compararTalles, numero, partirLista, detectarColumnas };
