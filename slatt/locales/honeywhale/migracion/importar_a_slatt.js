"use strict";
/*
 * Importa en Slatt lo que exportó exportar_app_vieja.py (datos_app_vieja.json):
 *   - fotos de los productos (los productos se cargan antes con el importador de Posnic,
 *     con SKU HW-001, HW-002..., sin precio)
 *   - clientes (con su DNI en "documento")
 *   - garantías (con su mismo número)
 *
 * Uso (con Slatt corriendo, desde la carpeta del repo):
 *   node slatt/locales/honeywhale/migracion/importar_a_slatt.js
 *
 * Es seguro correrlo dos veces: no duplica clientes (por DNI) ni garantías (por número).
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const RAIZ = path.resolve(__dirname, "..", "..", "..", "..");
const { MongoClient, ObjectId } = require(
  path.join(RAIZ, "api", "node_modules", "mongodb"),
);
const UPLOADS =
  process.env.POSNIC_UPLOADS_DIR || path.join(RAIZ, "api", "uploads");
const URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:47017/PosnicPro";

(async () => {
  const datos = JSON.parse(
    fs.readFileSync(path.join(__dirname, "datos_app_vieja.json"), "utf8"),
  );
  const cliente = await MongoClient.connect(URI);
  const db = cliente.db();
  const items = db.collection("items");
  const customers = db.collection("customers");
  const garantias = db.collection("garantias");

  const molde = await customers.findOne({ name: /walk-?in/i });
  if (!molde)
    throw new Error(
      'No encontré el cliente "Walk-in" del local: ¿está creada la tienda?',
    );
  const license = molde.license;
  const branchId = molde.branch_id;
  const ahora = new Date();

  // ---------------------------------------------------------------- fotos
  const productoPorIdViejo = {};
  let fotos = 0;
  for (const p of datos.productos) {
    const sku = "HW-" + String(p.id).padStart(3, "0");
    const item = await items.findOne({
      itemid: sku,
      del_status: { $nin: [1, "1", true] },
    });
    if (!item) {
      console.warn(
        `  falta el producto ${sku} (${p.nombre}): importalo primero`,
      );
      continue;
    }
    productoPorIdViejo[p.id] = item;
    if (!p.foto_ruta || !fs.existsSync(p.foto_ruta)) continue;
    const ext = path
      .extname(p.foto_ruta)
      .toLowerCase()
      .replace(".", "")
      .replace("jpeg", "jpg");
    if (!["jpg", "png", "webp"].includes(ext)) continue;
    const buf = fs.readFileSync(p.foto_ruta);
    const key = `${String(license)}/items/${crypto.createHash("sha256").update(buf).digest("hex")}.${ext}`;
    const destino = path.join(UPLOADS, key);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    if (!fs.existsSync(destino)) fs.writeFileSync(destino, buf);
    const url = "/uploads/" + key;
    await items.updateOne(
      { _id: item._id },
      {
        $set: {
          image: url,
          cover_image: url,
          multi_image: [{ name: url, cover: "yes" }],
        },
      },
    );
    fotos++;
  }
  console.log(`Fotos: ${fotos} productos con foto.`);

  // ------------------------------------------------------------- clientes
  const clientePorIdViejo = {};
  let nuevos = 0;
  const digitos = (s) => String(s || "").replace(/\D/g, "");
  for (const c of datos.clientes) {
    const dni = digitos(c.dni);
    let existente = null;
    if (dni) {
      const conDoc = await customers
        .find({ documento: { $exists: true, $ne: "" } })
        .toArray();
      existente = conDoc.find((x) => digitos(x.documento) === dni) || null;
    }
    if (!existente) {
      const doc = {
        branch_id: branchId,
        branch_name: molde.branch_name || "",
        license,
        name: `${c.nombre} ${c.apellido}`
          .trim()
          .replace(/\b\p{L}/gu, (l) => l.toUpperCase()),
        documento: c.dni || "",
        observaciones: "Importado de la app vieja de Honeywhale",
        email: c.email || "",
        phone: c.celular || "",
        address: "",
        city: "",
        country: molde.country || "Argentina",
        country_id: molde.country_id || "",
        sortname: molde.sortname || "AR",
        state: molde.state || "",
        gst: "disable",
        gst_number: "",
        gst_type: "consumer",
        partial_balance: false,
        balance: 0,
        date: ahora,
        created_date: ahora,
        updated_date: ahora,
        created_by: "importacion",
        updated_by: "importacion",
      };
      const r = await customers.insertOne(doc);
      existente = { ...doc, _id: r.insertedId };
      nuevos++;
    }
    clientePorIdViejo[c.id] = existente;
  }
  console.log(
    `Clientes: ${nuevos} nuevos (${datos.clientes.length - nuevos} ya estaban).`,
  );

  // ------------------------------------------------------------ garantías
  let gNuevas = 0;
  for (const g of datos.garantias) {
    if (await garantias.findOne({ numero: g.id, branch_id: String(branchId) }))
      continue;
    const item = g.producto_id ? productoPorIdViejo[g.producto_id] : null;
    const cli = g.cliente_id ? clientePorIdViejo[g.cliente_id] : null;
    const cap = (s) =>
      String(s || "").replace(/\b\p{L}/gu, (l) => l.toUpperCase());
    await garantias.insertOne({
      numero: g.id,
      branch_id: String(branchId),
      cliente_id: cli ? cli._id : null,
      cliente: {
        nombre: cap(g.cli_nombre),
        apellido: cap(g.cli_apellido),
        dni: g.cli_dni || "",
        email: g.cli_email || "",
        celular: g.cli_celular || "",
      },
      producto_id: item ? item._id : null,
      producto: item
        ? { nombre: item.name, categoria: item.category_name || "" }
        : { nombre: "", categoria: "" },
      venta_id: null,
      venta_numero: (() => {
        try {
          return JSON.parse(g.extra || "{}").factura || "";
        } catch (e) {
          return "";
        }
      })(),
      numero_serie: g.numero_serie || "",
      fecha_venta: g.fecha_compra || null,
      fecha_entrega: g.fecha_entrega || null,
      vendedor: g.vendedor || "",
      meses: g.meses || 6,
      estado:
        g.estado === "Anulada"
          ? "Anulada"
          : g.estado === "En reclamo"
            ? "En reclamo"
            : "Activa",
      notas: g.notas || "",
      creado: g.creado ? new Date(g.creado.replace(" ", "T") + "Z") : ahora,
      creado_por: "importacion",
    });
    gNuevas++;
  }
  console.log(`Garantías: ${gNuevas} importadas.`);
  await cliente.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
