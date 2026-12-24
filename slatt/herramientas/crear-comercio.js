#!/usr/bin/env node
"use strict";
/*
 * Crea un comercio nuevo (su base vacía, la sucursal y el usuario administrador) en la
 * PC, sin la app de escritorio. Lo mismo que hace la pantalla de instalación de Posnic.
 *
 *   node slatt/herramientas/crear-comercio.js <local> [usuario] [clave] [mail]
 *
 * Sin usuario y clave, los pregunta. iniciar-slatt.bat <local> lo llama solo la primera
 * vez (si la base ya tiene un comercio, no pregunta ni hace nada: no pisa datos).
 * Si MongoDB no está prendido, lo prende mientras crea el comercio y después lo apaga.
 *
 * Cada local usa su propia base: honeywhale -> PosnicPro (la de siempre),
 * cualquier otro -> Slatt_<local>. Es la misma que elige iniciar-slatt.bat <local>.
 * Después: entrar con ese usuario. La primera vez que entra un administrador, Slatt
 * pasa local.json a la base solo (funciones, formas de pago, categorías, roles).
 */
const path = require("path");
const fs = require("fs");

const RAIZ = path.resolve(__dirname, "..", "..");
const API = path.join(RAIZ, "api");
const [local, usuarioArg, claveArg, mail] = process.argv.slice(2);

function salir(msg) {
  console.error("\n  " + msg + "\n");
  process.exit(1);
}

if (!local)
  salir("Uso: node slatt/herramientas/crear-comercio.js <local> [usuario] [clave] [mail]");
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(local)) salir("Nombre de local inválido.");
const archivo = path.join(RAIZ, "slatt", "locales", local, "local.json");
if (!fs.existsSync(archivo)) salir(`No existe slatt/locales/${local}/local.json`);
const datosLocal = JSON.parse(fs.readFileSync(archivo, "utf8"));

// La misma base que usa iniciar-slatt.bat (slatt/herramientas/iniciar-locales.js) (puerto de MongoDB de npm run dev).
require(path.join(API, "node_modules", "dotenv")).config({
  path: path.join(API, ".env"),
  quiet: true,
});
const puerto = process.env.POSNIC_MONGO_PORT || "47017";
// local.json -> "base" (honeywhale: PosnicPro, la de siempre); si no, Slatt_<local>.
// En el servidor la dirección completa (con la base) viene en SLATT_MONGODB_URI.
const base = process.env.SLATT_MONGODB_URI
  ? new URL(process.env.SLATT_MONGODB_URI).pathname.slice(1)
  : datosLocal.base || "Slatt_" + local.replace(/-/g, "_");
process.env.MONGODB_URI =
  process.env.SLATT_MONGODB_URI || `mongodb://127.0.0.1:${puerto}/${base}`;
process.chdir(API);

// Las respuestas se guardan en una cola: si llegan juntas (pegadas o por un pipe) no se pierden.
let rl = null;
const respuestas = [];
const esperando = [];
function preguntar(texto) {
  if (!rl) {
    rl = require("readline").createInterface({ input: process.stdin });
    rl.on("line", (l) => (esperando.length ? esperando.shift()(l.trim()) : respuestas.push(l.trim())));
  }
  process.stdout.write(texto);
  return respuestas.length
    ? Promise.resolve(respuestas.shift())
    : new Promise((ok) => esperando.push(ok));
}

(async () => {
  const { ObjectId } = require(path.join(API, "node_modules", "mongodb"));
  const mongoose = require(path.join(API, "node_modules", "mongoose"));
  let mongo = null;
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 3000 });
  } catch (e) {
    // MongoDB apagado: se prende el mismo que usa npm run dev.
    process.env.POSNIC_MONGO_PORT = puerto;
    const MongoDBManager = require(path.join(RAIZ, "src", "mongodb-manager.js"));
    mongo = new MongoDBManager();
    await mongo.start();
    await mongoose.connect(process.env.MONGODB_URI);
  }
  const terminar = async (codigo) => {
    if (rl) rl.close();
    await mongoose.disconnect().catch(() => {});
    if (mongo) await mongo.stop().catch(() => {});
    process.exit(codigo);
  };
  if (await mongoose.connection.db.collection("users").findOne({})) {
    console.log(`  El comercio "${local}" ya está creado (base ${base}).`);
    return terminar(0);
  }
  console.log(`\n  Primera vez de "${datosLocal.nombre || local}": creá el usuario administrador.`);
  const usuario = usuarioArg || (await preguntar("  Usuario: "));
  const clave = claveArg || (await preguntar("  Clave (6 o más letras o números): "));
  if (!/^[\w.@-]{3,40}$/.test(usuario)) {
    console.error("  Usuario inválido (letras, números, punto o guión).");
    return terminar(1);
  }
  if (clave.length < 6) {
    console.error("  La clave tiene que tener al menos 6 letras o números.");
    return terminar(1);
  }
  const InstallService = require(path.join(API, "src", "services", "install.service"));
  const tienda = datosLocal.tienda || {};
  const r = await new InstallService().processInstallation({
    register_companyname: datosLocal.nombre_corto || datosLocal.nombre || local,
    register_username: usuario,
    register_useremail: mail || `${usuario}@${local}.local`,
    register_userphone: (tienda.telefono || "").replace(/\D/g, "") || "0000000000",
    register_userpassword: clave,
    register_license: new ObjectId().toString(),
    register_firstname: usuario,
    register_lastname: "",
    register_address: tienda.direccion || "",
    register_fullnumber: (tienda.telefono || "").replace(/\D/g, ""),
    register_country: "Argentina",
    register_countryid: "10",
    register_state: "Buenos Aires",
    register_currency: datosLocal.moneda || "ARS",
    register_timezone: datosLocal.zona_horaria || "America/Argentina/Buenos_Aires",
    businessType: "electrical",
    register_demo: "0",
    register_status: "active",
  });
  if (!r || r.status !== true) {
    console.error("  No se pudo crear: " + ((r && r.message) || "error"));
    return terminar(1);
  }
  // Sin la bienvenida de Posnic: su "Ahora no" carga productos de muestra y el
  // comercio tiene que arrancar vacío.
  await mongoose.connection.db
    .collection("branches")
    .updateMany({}, { $set: { first_run_done: true, first_run_decided: true } });
  console.log(`\n  Listo: comercio "${local}" creado en la base ${base}.`);
  console.log(`  Entrá con el usuario "${usuario}".\n`);
  return terminar(0);
})().catch((e) => salir(e.message));
