#!/usr/bin/env node
"use strict";
/*
 * Lleva los productos de un comercio (con sus fotos) de una instalación a otra, por git.
 *
 *   node slatt/herramientas/catalogo.js exportar <local>            base -> slatt/locales/<local>/catalogo/
 *   node slatt/herramientas/catalogo.js cargar <local>              muestra qué haría, sin tocar nada
 *   node slatt/herramientas/catalogo.js cargar <local> --aplicar    catalogo/ -> base
 *
 * En el servidor: slatt-alta --catalogo <local> [--aplicar]
 *
 * El repositorio es PÚBLICO: se exporta solo lo que ve un cliente (código, nombre,
 * categoría, descripción, precio de venta y fotos). Costos, stock y proveedores no.
 *
 * Cargar no borra ni pisa nada: los productos se buscan por código. Los que faltan se
 * crean, con costo y stock en 0. A los que ya están solo se les completa la foto y la
 * descripción si no tienen; el precio, el costo y el stock no se tocan. Se puede repetir.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const RAIZ = path.resolve(__dirname, "..", "..");
const API = path.join(RAIZ, "api");
const { MongoClient } = require(path.join(API, "node_modules", "mongodb"));
const [accion, local, ...opciones] = process.argv.slice(2);

function salir(msg) {
  console.error("\n  " + msg + "\n");
  process.exit(1);
}

if (!["exportar", "cargar"].includes(accion) || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(local || ""))
  salir("Uso: node slatt/herramientas/catalogo.js exportar|cargar <local> [--aplicar]");
if (opciones.some((o) => o !== "--aplicar")) salir(`Opción desconocida: ${opciones.join(" ")}`);
const aplicar = opciones.includes("--aplicar");
const archivoLocal = path.join(RAIZ, "slatt", "locales", local, "local.json");
if (!fs.existsSync(archivoLocal)) salir(`No existe slatt/locales/${local}/local.json`);
const datosLocal = JSON.parse(fs.readFileSync(archivoLocal, "utf8"));

// La misma base que usan crear-comercio.js e iniciar-locales.js.
const base = datosLocal.base || "Slatt_" + local.replace(/-/g, "_");
const URI =
  process.env.SLATT_MONGODB_URI ||
  `mongodb://127.0.0.1:${process.env.POSNIC_MONGO_PORT || 47017}/${base}`;
const SUBIDAS = process.env.POSNIC_UPLOADS_DIR || path.join(API, "uploads");
const CARPETA = path.join(RAIZ, "slatt", "locales", local, "catalogo");
const LISTA = path.join(CARPETA, "productos.json");
const VIGENTES = { del_status: { $nin: [1, "1", true] } };

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const clave = (s) => String(s || "").trim().toLowerCase();
const tieneFoto = (it) => /\/uploads\//.test(it.image || "");

async function exportar(db) {
  const items = await db.collection("items").find(VIGENTES).sort({ itemid: 1, name: 1 }).toArray();
  if (!items.length) salir(`${datosLocal.nombre} no tiene productos: no hay nada para exportar.`);
  const codigos = new Set();
  const archivos = new Map();
  const productos = items.map((it) => {
    const codigo = String(it.itemid || "").trim();
    if (!codigo) salir(`"${it.name}" no tiene código: ponéselo antes de exportar.`);
    if (codigos.has(clave(codigo))) salir(`El código "${codigo}" está repetido.`);
    codigos.add(clave(codigo));
    // Primero la de portada.
    const urls = [it.cover_image, it.image, ...(it.multi_image || []).map((f) => f && f.name)];
    const fotos = [...new Set(urls.filter((u) => /^\/uploads\//.test(u || "")))].map((u) => {
      const origen = path.join(SUBIDAS, u.replace(/^\/uploads\//, ""));
      if (!fs.existsSync(origen)) salir(`Falta la foto de "${codigo}": ${origen}`);
      archivos.set(path.basename(u), origen);
      return path.basename(u);
    });
    return {
      codigo,
      nombre: it.name,
      categoria: it.category_name || "",
      ...(it.barcode_id ? { codigo_barras: it.barcode_id } : {}),
      precio: Number(it.selling_price) || 0,
      orden: Number(it.sort_order) || 0,
      descripcion: it.description || "",
      fotos: [...new Set(fotos)],
    };
  });
  const destino = path.join(CARPETA, "fotos");
  fs.mkdirSync(destino, { recursive: true });
  for (const [nombre, origen] of archivos) fs.copyFileSync(origen, path.join(destino, nombre));
  for (const f of fs.readdirSync(destino)) if (!archivos.has(f)) fs.unlinkSync(path.join(destino, f));
  fs.writeFileSync(LISTA, JSON.stringify({ local, productos }, null, 2) + "\n");
  console.log(
    `\n  ${datosLocal.nombre}: ${productos.length} productos ` +
      `(${productos.filter((p) => p.fotos.length).length} con foto) y ${archivos.size} fotos.\n`,
  );
}

async function cargar(db) {
  if (!fs.existsSync(LISTA)) salir(`No hay catálogo para "${local}" (falta ${LISTA}).`);
  const { productos } = JSON.parse(fs.readFileSync(LISTA, "utf8"));
  const sucursales = await db.collection("branches").find().toArray();
  if (!sucursales.length) salir(`El comercio "${local}" todavía no está creado en la base.`);
  if (sucursales.length > 1) salir("El comercio tiene más de una sucursal: esto carga en una sola.");
  const suc = sucursales[0];
  const usuario =
    (await db.collection("users").findOne({ usertype: { $in: ["super_admin", "admin"] } })) ||
    (await db.collection("users").findOne({}));
  if (!usuario) salir(`El comercio "${local}" no tiene usuario administrador.`);
  const impuesto = await db.collection("grouptax").findOne({ branch_id: suc._id, rate: 0 });
  const unidad = await db.collection("unit").findOne({ branch_id: suc._id, value: "qty" });
  if (!impuesto || !unidad) salir("Faltan el impuesto 0% o la unidad del comercio.");

  const ahora = new Date();
  const quien = {
    created_date: ahora,
    created_by: usuario.username,
    created_by_id: usuario._id,
    updated_date: ahora,
    updated_by: usuario.username,
    updated_by_id: usuario._id,
  };
  const items = db.collection("items");
  const existentes = new Map(
    (await items.find({ ...VIGENTES, branch_id: suc._id }).toArray()).map((i) => [clave(i.itemid), i]),
  );
  const categorias = new Map(
    (await db.collection("categories").find({ ...VIGENTES, branch_id: suc._id }).toArray()).map((c) => [clave(c.name), c]),
  );

  // Las fotos van como las guarda Posnic: <licencia>/items/<sha256>.<ext>
  const subirFotos = (nombres) =>
    nombres.map((nombre) => {
      const buf = fs.readFileSync(path.join(CARPETA, "fotos", path.basename(nombre)));
      const relativa = `${suc.license}/items/${sha(buf)}${path.extname(nombre).toLowerCase()}`;
      const destino = path.join(SUBIDAS, relativa);
      if (aplicar && !fs.existsSync(destino)) {
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.writeFileSync(destino, buf);
      }
      return "/uploads/" + relativa;
    });
  const camposFoto = (urls) => ({
    image: urls[0],
    cover_image: urls[0],
    multi_image: urls.map((name, i) => ({ name, cover: i === 0 ? "yes" : "no" })),
  });

  const cuenta = { nuevos: 0, completados: 0, iguales: 0, categorias: 0 };
  for (const p of productos) {
    const ya = existentes.get(clave(p.codigo));
    if (ya) {
      const set = {};
      if (!tieneFoto(ya) && p.fotos.length) Object.assign(set, camposFoto(subirFotos(p.fotos)));
      if (!ya.description && p.descripcion) set.description = p.descripcion;
      if (!Object.keys(set).length) {
        cuenta.iguales++;
        continue;
      }
      if (aplicar)
        await items.updateOne(
          { _id: ya._id },
          { $set: { ...set, updated_date: ahora, updated_by: usuario.username, updated_by_id: usuario._id } },
        );
      cuenta.completados++;
      continue;
    }
    let cat = categorias.get(clave(p.categoria));
    if (!cat) {
      cat = {
        name: p.categoria,
        discount_amount: "0",
        discount_percentage: 0,
        description: "",
        image: "category.svg",
        branch_id: suc._id,
        branch_name: suc.branch_name,
        license: suc.license,
        ...quien,
      };
      if (aplicar) await db.collection("categories").insertOne(cat);
      categorias.set(clave(p.categoria), cat);
      cuenta.categorias++;
    }
    const nuevo = {
      branch_id: suc._id,
      license: suc.license,
      branch_name: suc.branch_name,
      branch_access: [{ branch_id: suc._id, branch_name: suc.branch_name }],
      date: ahora,
      ...quien,
      name: p.nombre,
      itemid: p.codigo,
      barcode_id: p.codigo_barras || "",
      supplier_name: "",
      category_name: cat.name,
      category_id: cat._id,
      discount_amount: 0,
      discount_percentage: 0,
      hsncode: "",
      hsndescription: "",
      tax_method: "default",
      tax_name: impuesto.name,
      tax_id: impuesto._id,
      tax: 0,
      tax_type: "inclusive",
      tax_fields: impuesto.tax_fields,
      mrp_price: p.precio,
      company_price: 0,
      selling_price: p.precio,
      available_quantity: 0,
      ...(p.fotos.length ? camposFoto(subirFotos(p.fotos)) : { image: "item.svg" }),
      item_status: "regular",
      sort_order: p.orden,
      description: p.descripcion,
      track_inventory: true,
      ecommerce: false,
      negative_stock: false,
      unit_id: unidad._id,
      unit: unidad.value,
    };
    if (aplicar) await items.insertOne(nuevo);
    existentes.set(clave(p.codigo), nuevo);
    cuenta.nuevos++;
  }
  console.log(`\n  ${datosLocal.nombre}: ${productos.length} productos en el catálogo.`);
  console.log(`    nuevos:                              ${cuenta.nuevos}`);
  console.log(`    se les completa foto o descripción:  ${cuenta.completados}`);
  console.log(`    ya estaban, no se tocan:             ${cuenta.iguales}`);
  if (cuenta.categorias) console.log(`    categorías nuevas:                   ${cuenta.categorias}`);
  console.log(
    aplicar
      ? "\n  Listo, cargado.\n"
      : "\n  Todavía no se cambió nada. Para cargarlos, el mismo comando con --aplicar al final.\n",
  );
}

(async () => {
  const cliente = await MongoClient.connect(URI, { serverSelectionTimeoutMS: 5000 }).catch(() =>
    salir("No pude conectar con MongoDB. En la PC, abrí antes iniciar-slatt.bat."),
  );
  try {
    await (accion === "exportar" ? exportar : cargar)(cliente.db());
  } finally {
    await cliente.close();
  }
})().catch((e) => salir(e.message));
