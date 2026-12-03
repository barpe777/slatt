#!/usr/bin/env node
"use strict";
/*
 * SLATT - respaldo de la base de datos (sin herramientas extra de MongoDB).
 *
 *   node slatt/respaldo.js exportar <carpeta>   guarda todas las colecciones en <carpeta>
 *   node slatt/respaldo.js importar <carpeta>   las carga en esta PC (REEMPLAZA lo que haya)
 *
 * Cada colección queda en un archivo <nombre>.json (EJSON, conserva fechas e ids).
 * La base es la que usa Slatt: mongodb://127.0.0.1:47017/PosnicPro (o MONGO_URI / SLATT_MONGO).
 * Slatt tiene que estar corriendo (es quien levanta MongoDB).
 *
 * El respaldo tiene datos de clientes y contraseñas (cifradas) de los usuarios:
 * guardalo en un lugar privado, nunca en el repositorio.
 */
const fs = require("fs");
const path = require("path");

const { MongoClient, BSON } = require(
  path.join(__dirname, "..", "api", "node_modules", "mongodb"),
);
const { EJSON } = BSON;

const URI = process.env.SLATT_MONGO || "mongodb://127.0.0.1:47017/PosnicPro";

async function exportar(carpeta) {
  fs.mkdirSync(carpeta, { recursive: true });
  const c = await MongoClient.connect(URI);
  const db = c.db();
  const cols = await db.listCollections({}, { nameOnly: true }).toArray();
  let total = 0;
  for (const { name } of cols) {
    if (name.startsWith("system.")) continue;
    const docs = await db.collection(name).find().toArray();
    fs.writeFileSync(
      path.join(carpeta, name + ".json"),
      EJSON.stringify(docs, { relaxed: false }),
    );
    total += docs.length;
  }
  await c.close();
  console.log(
    `Listo: ${cols.length} colecciones, ${total} documentos en ${carpeta}`,
  );
}

async function importar(carpeta) {
  const archivos = fs.readdirSync(carpeta).filter((f) => f.endsWith(".json"));
  if (!archivos.length) throw new Error("No hay archivos .json en " + carpeta);
  const c = await MongoClient.connect(URI);
  const db = c.db();
  let total = 0;
  for (const f of archivos) {
    const name = f.slice(0, -5);
    const docs = EJSON.parse(fs.readFileSync(path.join(carpeta, f), "utf8"), {
      relaxed: false,
    });
    await db.collection(name).deleteMany({});
    if (docs.length) await db.collection(name).insertMany(docs);
    total += docs.length;
  }
  await c.close();
  console.log(
    `Listo: ${archivos.length} colecciones, ${total} documentos cargados`,
  );
}

const [accion, carpeta] = process.argv.slice(2);
const fn = { exportar, importar }[accion];
if (!fn || !carpeta) {
  console.log(
    "Uso: node slatt/respaldo.js exportar <carpeta> | importar <carpeta>",
  );
  process.exit(1);
}
fn(path.resolve(carpeta)).catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
