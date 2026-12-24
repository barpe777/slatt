#!/usr/bin/env node
"use strict";
/*
 * Cambia el usuario y la clave del administrador de un comercio, en la PC.
 * Sirve cuando nadie se acuerda con qué usuario entrar.
 *
 *   node slatt/herramientas/cambiar-clave.js <local> <usuario> <clave> [usuario_actual]
 *
 * Sin usuario_actual, cambia el primer administrador de la base. Si alguien
 * quedó bloqueado por intentos fallidos, lo desbloquea. No toca otros datos.
 * Si MongoDB no está prendido, lo prende mientras tanto y después lo apaga.
 */
const path = require("path");
const fs = require("fs");

const RAIZ = path.resolve(__dirname, "..", "..");
const API = path.join(RAIZ, "api");
const [local, usuario, clave, actual] = process.argv.slice(2);

function salir(msg) {
  console.error("\n  " + msg + "\n");
  process.exit(1);
}

if (!local || !usuario || !clave)
  salir("Uso: node slatt/herramientas/cambiar-clave.js <local> <usuario> <clave> [usuario_actual]");
if (usuario.length < 3) salir("El usuario tiene que tener al menos 3 letras.");
if (clave.length < 5 || clave.length > 20) salir("La clave tiene que tener entre 5 y 20 caracteres.");
const archivo = path.join(RAIZ, "slatt", "locales", local, "local.json");
if (!fs.existsSync(archivo)) salir(`No existe slatt/locales/${local}/local.json`);
const datosLocal = JSON.parse(fs.readFileSync(archivo, "utf8"));

require(path.join(API, "node_modules", "dotenv")).config({
  path: path.join(API, ".env"),
  quiet: true,
});
const puerto = process.env.POSNIC_MONGO_PORT || "47017";
// En el servidor la dirección completa (con la base) viene en SLATT_MONGODB_URI.
const base = process.env.SLATT_MONGODB_URI
  ? new URL(process.env.SLATT_MONGODB_URI).pathname.slice(1)
  : datosLocal.base || "Slatt_" + local.replace(/-/g, "_");
const uri = process.env.SLATT_MONGODB_URI || `mongodb://127.0.0.1:${puerto}/${base}`;
process.chdir(API);

(async () => {
  const mongoose = require(path.join(API, "node_modules", "mongoose"));
  const bcrypt = require(path.join(API, "node_modules", "bcryptjs"));
  let mongo = null;
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
  } catch (e) {
    process.env.POSNIC_MONGO_PORT = puerto;
    const MongoDBManager = require(path.join(RAIZ, "src", "mongodb-manager.js"));
    mongo = new MongoDBManager();
    await mongo.start();
    await mongoose.connect(uri);
  }
  const terminar = async (codigo) => {
    await mongoose.disconnect().catch(() => {});
    if (mongo) await mongo.stop().catch(() => {});
    process.exit(codigo);
  };

  const users = mongoose.connection.db.collection("users");
  const filtro = actual
    ? { $or: [{ username: actual }, { email: actual }] }
    : { usertype: { $in: ["admin", "superadmin", "owner"] } };
  let u = await users.findOne(filtro, { sort: { _id: 1 } });
  if (!u && !actual) u = await users.findOne({}, { sort: { _id: 1 } });
  if (!u) {
    console.error(`\n  No hay usuarios en la base ${base}.\n`);
    return terminar(1);
  }
  const otro = await users.findOne({ username: usuario, _id: { $ne: u._id } });
  if (otro) {
    console.error(`\n  Ya hay otro usuario "${usuario}" en ${base}.\n`);
    return terminar(1);
  }
  // Posnic guarda bcrypt(base64(clave)).
  const hash = await bcrypt.hash(Buffer.from(clave).toString("base64"), 12);
  await users.updateOne(
    { _id: u._id },
    {
      $set: { username: usuario, password: hash },
      $unset: { login_attempts: "", lock_until: "", locked_until: "", failed_attempts: "" },
    },
  );
  console.log(
    `\n  Listo: en ${datosLocal.nombre || local} (base ${base}) el usuario "${u.username}" ahora es "${usuario}" con la clave nueva.\n`,
  );
  return terminar(0);
})().catch((e) => salir(e.message));
