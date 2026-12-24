#!/usr/bin/env node
"use strict";
/*
 * Crea (o actualiza) un empleado de un comercio, en la PC.
 *
 *   node slatt/herramientas/crear-usuario.js <local> <usuario> <clave> [rol]
 *
 * El rol es la "clave" de un rol de local.json -> "roles" (por defecto: vendedor).
 * El empleado queda con ese rol (vende, carga clientes; no ve datos del local,
 * funciones, costos ni usuarios) y con acceso a la sucursal del comercio.
 * Si el usuario ya existe, le cambia la clave y el rol.
 *
 * Las claves no se guardan en ningún archivo: solo en la base del comercio.
 * Si MongoDB no está prendido, lo prende mientras tanto y después lo apaga.
 */
const path = require("path");
const fs = require("fs");

const RAIZ = path.resolve(__dirname, "..", "..");
const API = path.join(RAIZ, "api");
const [local, usuario, clave, rolClave = "vendedor"] = process.argv.slice(2);

function salir(msg) {
  console.error("\n  " + msg + "\n");
  process.exit(1);
}

if (!local || !usuario || !clave)
  salir("Uso: node slatt/herramientas/crear-usuario.js <local> <usuario> <clave> [rol]");
if (usuario.length < 3) salir("El usuario tiene que tener al menos 3 letras.");
if (clave.length < 5 || clave.length > 20)
  salir(`La clave de "${usuario}" tiene que tener entre 5 y 20 caracteres (tiene ${clave.length}).`);
const archivo = path.join(RAIZ, "slatt", "locales", local, "local.json");
if (!fs.existsSync(archivo)) salir(`No existe slatt/locales/${local}/local.json`);
const datosLocal = JSON.parse(fs.readFileSync(archivo, "utf8"));
const rolLocal = (datosLocal.roles || []).find((r) => r.clave === rolClave);
if (!rolLocal) salir(`El local "${local}" no tiene el rol "${rolClave}" en local.json -> roles.`);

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
// Los modelos de Posnic abren su propia conexión con MONGODB_URI.
process.env.MONGODB_URI = uri;
process.chdir(API);

(async () => {
  const mongoose = require(path.join(API, "node_modules", "mongoose"));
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

  const db = mongoose.connection.db;
  const { runWithTenant } = require(path.join(API, "src", "db", "tenant-context"));
  const User = require(path.join(API, "src", "models", "user.model"));

  const admin = await db
    .collection("users")
    .findOne({ usertype: { $in: ["super_admin", "admin"] } }, { sort: { _id: 1 } });
  if (!admin) {
    console.error(`\n  ${base} no tiene administrador: primero arrancá el comercio una vez.\n`);
    return terminar(1);
  }
  const license = admin.license;
  // El rol lo crea Slatt la primera vez que entra el administrador; si todavía
  // no entró, se crea acá con lo que dice local.json.
  const ahora = new Date();
  await db.collection("roles").updateOne(
    { key: rolLocal.clave, license },
    {
      $set: {
        name: rolLocal.nombre,
        description: rolLocal.descripcion || "",
        access: rolLocal.access,
        branch_scope: "all",
        is_system: false,
        updated_date: ahora,
      },
      $setOnInsert: { key: rolLocal.clave, license, created_date: ahora },
    },
    { upsert: true },
  );
  const rol = await db.collection("roles").findOne({ key: rolLocal.clave, license });

  const sucursales = (admin.branch_access || []).map((b) => b.branch_id).filter(Boolean);
  const branch = await db
    .collection("branches")
    .findOne(sucursales.length ? { _id: { $in: sucursales } } : { license });
  if (!branch) {
    console.error(`\n  No encontré la sucursal de ${base}.\n`);
    return terminar(1);
  }

  const existente = await db.collection("users").findOne({ username: usuario, license });
  const data = {
    name: usuario,
    // Posnic no deja dos usuarios con el mismo mail: cada empleado lleva uno propio.
    email: existente?.email || `${usuario}@${local}.slatt`,
    firstname: existente?.firstname || usuario.charAt(0).toUpperCase() + usuario.slice(1),
    lastname: existente?.lastname || "",
    password: clave,
    retype_password: clave,
    check_password: "yes",
    usertype: "normal",
    user_status: "active",
    role_id: String(rol._id),
    branch_data: [{ branch_id: String(branch._id), branch_name: branch.branch_name || branch.name || "" }],
  };
  const r = await runWithTenant({ db }, () =>
    User.userInsertUpdate(data, existente ? String(existente._id) : "", {
      user: admin,
      license,
    }),
  );
  if (r && r.status === true) {
    console.log(
      `  ${existente ? "Actualizado" : "Creado"}: ${usuario} (${rol.name}) en ${datosLocal.nombre || local}`,
    );
    return terminar(0);
  }
  console.error(`\n  No se pudo guardar "${usuario}": ${(r && r.message) || "sin detalle"}\n`);
  return terminar(1);
})().catch((e) => salir(e.message));
