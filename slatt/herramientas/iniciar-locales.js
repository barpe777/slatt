#!/usr/bin/env node
"use strict";
/*
 * Arranca todos los comercios de Slatt a la vez, cada uno con su base.
 *
 *   node slatt/herramientas/iniciar-locales.js              todos
 *   node slatt/herramientas/iniciar-locales.js globaltech   solo ese
 *
 * (iniciar-slatt.bat llama a esto.)
 *
 * Cada comercio es un proceso aparte de la API (scripts/dev-server.js) en su
 * puerto (local.json -> "puerto") y con su base (local.json -> "base", o
 * Slatt_<comercio>). Comparten un solo MongoDB. Se entra por
 * http://<comercio>.localhost:<puerto>, y en la pantalla de login se puede
 * pasar de un comercio al otro.
 *
 * La primera vez de un comercio sin usuarios pide el usuario administrador
 * (slatt/herramientas/crear-comercio.js).
 */
const fs = require("fs");
const net = require("net");
const http = require("http");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const RAIZ = path.resolve(__dirname, "..", "..");
const LOCALES = path.join(RAIZ, "slatt", "locales");
const MONGO_PUERTO = Number(process.env.POSNIC_MONGO_PORT) || 47017;
const { todosLosLocales } = require(path.join(RAIZ, "slatt", "servidor.js"));

function salir(msg) {
  console.error(`\n  [ERROR] ${msg}\n`);
  process.exit(1);
}

function leerLocal(id) {
  const archivo = path.join(LOCALES, id, "local.json");
  if (!fs.existsSync(archivo))
    salir(`No existe el comercio "${id}" (falta slatt/locales/${id}/local.json)`);
  const l = JSON.parse(fs.readFileSync(archivo, "utf8"));
  return {
    id: l.id || id,
    nombre: l.nombre || id,
    puerto: Number(l.puerto) || 3000,
    base: l.base || "Slatt_" + (l.id || id).replace(/-/g, "_"),
  };
}

const pedido = (process.argv[2] || "").trim();
const comercios = (pedido
  ? [pedido]
  : fs
      .readdirSync(LOCALES)
      .filter((d) => fs.existsSync(path.join(LOCALES, d, "local.json")))
).map(leerLocal);
// El de base.json -> "local_por_defecto" primero: es el que se abre en el navegador.
const defecto = (() => {
  try {
    return require(path.join(RAIZ, "slatt", "base.json")).local_por_defecto;
  } catch (e) {
    return null;
  }
})();
comercios.sort((a, b) => (b.id === defecto) - (a.id === defecto));
if (!comercios.length) salir("No hay comercios en slatt/locales.");

const puertos = new Set();
for (const c of comercios) {
  if (puertos.has(c.puerto))
    salir(`Dos comercios usan el puerto ${c.puerto}: cambiá "puerto" en su local.json.`);
  puertos.add(c.puerto);
}

function escuchando(puerto) {
  return new Promise((ok) => {
    const s = net.connect(puerto, "127.0.0.1");
    s.once("connect", () => (s.destroy(), ok(true)));
    s.once("error", () => ok(false));
  });
}

function apiLista(puerto) {
  return new Promise((ok) => {
    const r = http.get(
      { host: "127.0.0.1", port: puerto, path: "/api/slatt/local", timeout: 2000 },
      (res) => (res.resume(), ok(res.statusCode === 200)),
    );
    r.on("error", () => ok(false));
    r.on("timeout", () => (r.destroy(), ok(false)));
  });
}

async function esperar(prueba, segundos) {
  for (let i = 0; i < segundos; i++) {
    if (await prueba()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

/* Cada línea de cada comercio sale con su nombre adelante. */
function conPrefijo(stream, prefijo, destino) {
  let resto = "";
  stream.on("data", (b) => {
    const lineas = (resto + b.toString()).split(/\r?\n/);
    resto = lineas.pop();
    for (const l of lineas) destino.write(`${prefijo} ${l}\n`);
  });
  stream.on("end", () => resto && destino.write(`${prefijo} ${resto}\n`));
}

const hijos = [];
let apagando = false;

function arrancar(c) {
  const hijo = spawn(process.execPath, [path.join(RAIZ, "scripts", "dev-server.js")], {
    cwd: RAIZ,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      SLATT_LOCAL: c.id,
      PORT: String(c.puerto),
      POSNIC_MONGO_PORT: String(MONGO_PUERTO),
      MONGODB_URI: `mongodb://127.0.0.1:${MONGO_PUERTO}/${c.base}`,
    },
  });
  const prefijo = `[${c.id}]`.padEnd(13);
  conPrefijo(hijo.stdout, prefijo, process.stdout);
  conPrefijo(hijo.stderr, prefijo, process.stderr);
  hijo.on("exit", (codigo) => {
    if (apagando) return;
    console.error(`\n  ${c.nombre} se cerró (código ${codigo}). Se apaga todo.`);
    apagar(codigo || 1);
  });
  hijos.push(hijo);
  return hijo;
}

function apagar(codigo = 0) {
  if (apagando) return;
  apagando = true;
  console.log("\n  Apagando los comercios...");
  // Los demás primero; el primero es el que levantó MongoDB y lo apaga al final.
  for (const h of hijos.slice().reverse()) {
    try {
      h.kill("SIGINT");
    } catch (e) {
      /* ya no estaba */
    }
  }
  setTimeout(() => process.exit(codigo), 4000);
}
process.on("SIGINT", () => apagar(0));
process.on("SIGTERM", () => apagar(0));

function abrirNavegador(url) {
  if (process.env.SLATT_SIN_NAVEGADOR) return;
  const cmd =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref();
  } catch (e) {
    /* que lo abran a mano */
  }
}

(async () => {
  console.log(
    `\n  Slatt: ${comercios.map((c) => `${c.nombre} (base ${c.base})`).join(", ")}\n`,
  );

  // Pantallas de Posnic cambiadas (por ejemplo tras un git pull) y sin compilar:
  // se compilan antes de arrancar (scripts/dev-server.js solo compila si no hay nada).
  const FRONT = path.join(RAIZ, "frontend");
  const viejo = ["login.html", "dashboard.html"].some((f) => {
    const fuente = path.join(FRONT, f);
    const hecho = path.join(FRONT, "public", f);
    return (
      fs.existsSync(fuente) &&
      fs.existsSync(hecho) &&
      fs.statSync(fuente).mtimeMs > fs.statSync(hecho).mtimeMs
    );
  });
  if (viejo) {
    console.log("  Hay cambios en las pantallas: compilando (unos segundos)...");
    const r = spawnSync("npx", ["gulp", "build"], {
      cwd: FRONT,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (r.status !== 0) salir("No se pudo compilar el frontend (cd frontend && npx gulp build).");
  }

  // Un comercio nuevo, sin usuarios: crear su base y pedir el administrador.
  for (const c of comercios) {
    const r = spawnSync(
      process.execPath,
      [path.join(RAIZ, "slatt", "herramientas", "crear-comercio.js"), c.id],
      {
        cwd: RAIZ,
        stdio: "inherit",
        env: { ...process.env, SLATT_MONGODB_URI: `mongodb://127.0.0.1:${MONGO_PUERTO}/${c.base}` },
      },
    );
    if (r.status !== 0) salir(`No se pudo preparar la base de ${c.nombre}.`);
  }

  for (const [i, c] of comercios.entries()) {
    if (await escuchando(c.puerto))
      salir(
        `El puerto ${c.puerto} (${c.nombre}) ya está ocupado: ¿quedó abierta otra ventana de Slatt?`,
      );
    arrancar(c);
    // El primero levanta MongoDB; los demás lo usan. Se espera a que esté.
    if (i === 0 && comercios.length > 1) {
      if (!(await esperar(() => escuchando(MONGO_PUERTO), 180)))
        salir("MongoDB no arrancó.");
    }
  }

  const listos = await Promise.all(
    comercios.map((c) => esperar(() => apiLista(c.puerto), 180)),
  );
  const direcciones = Object.fromEntries(
    todosLosLocales().map((l) => [l.id, l.url]),
  );
  console.log("\n  ────────────────────────────────────────────────");
  comercios.forEach((c, i) => {
    const url = (direcciones[c.id] || `http://localhost:${c.puerto}`) + "/public/login.html";
    console.log(`   ${listos[i] ? "Listo" : "NO RESPONDE"}  ${c.nombre.padEnd(20)} ${url}`);
  });
  console.log("  ────────────────────────────────────────────────");
  console.log("   Se abre una pestaña por comercio; en el login también se puede cambiar.");
  console.log("   Para apagar todo: Ctrl+C en esta ventana.\n");

  // Se abre una pestaña por comercio (el de base.json -> "local_por_defecto" primero).
  for (const [i, c] of comercios.entries()) {
    if (!listos[i]) continue;
    abrirNavegador((direcciones[c.id] || `http://localhost:${c.puerto}`) + "/public/login.html");
    await new Promise((r) => setTimeout(r, 1500));
  }
})().catch((e) => salir(e.message));
