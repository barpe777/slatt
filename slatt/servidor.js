"use strict";
/*
 * SLATT - capa propia sobre Posnic.
 *
 * Posnic queda como base (ventas, stock, clientes, caja, usuarios). Todo lo que
 * es de Slatt vive en esta carpeta:
 *
 *   slatt/locales/<id>/local.json   configuración de cada local (qué se ve, datos del local)
 *   slatt/modulos/<nombre>/         módulos propios (api.js + archivos de pantalla)
 *   slatt/front/slatt.js            cargador que corre en el navegador
 *
 * El local activo sale de la variable SLATT_LOCAL (api/.env o iniciar-slatt.bat <local>).
 * Si no está, se usa el único local que haya en slatt/locales o, si hay varios, el de
 * base.json -> "local_por_defecto".
 */
const fs = require("fs");
const path = require("path");

const RAIZ = __dirname;
const LOCALES = path.join(RAIZ, "locales");
const MODULOS = path.join(RAIZ, "modulos");

function localActivoId() {
  const pedido = (process.env.SLATT_LOCAL || "").trim();
  if (pedido) return pedido;
  const hay = fs
    .readdirSync(LOCALES)
    .filter((d) => fs.existsSync(path.join(LOCALES, d, "local.json")));
  if (hay.length <= 1) return hay[0] || null;
  // Hay varios comercios y no se eligió ninguno: el de base.json -> "local_por_defecto".
  const base = path.join(RAIZ, "base.json");
  const defecto =
    fs.existsSync(base) && JSON.parse(fs.readFileSync(base, "utf8")).local_por_defecto;
  const elegido = hay.includes(defecto) ? defecto : hay[0];
  console.warn(
    `[slatt] hay ${hay.length} comercios (${hay.join(", ")}) y no se eligió ninguno con SLATT_LOCAL: se usa "${elegido}".`,
  );
  return elegido;
}

/* Sin ningún local configurado: Slatt neutro, solo con lo de base.json. */
const LOCAL_NEUTRO = { id: "slatt", nombre: "Slatt", nombre_corto: "Slatt", modulos: [] };

function cargarLocal(id = localActivoId()) {
  if (!id) return conBase({ ...LOCAL_NEUTRO });
  const archivo = path.join(LOCALES, id, "local.json");
  if (!fs.existsSync(archivo))
    throw new Error(`Slatt: no existe el local "${id}" (${archivo})`);
  const local = conBase(JSON.parse(fs.readFileSync(archivo, "utf8")));
  local.id = local.id || id;
  return local;
}

/* slatt/base.json: lo que vale para todos los comercios (sacar lo de India y de
   restaurante). Los ajustes del local pisan a los de la base; las listas se suman. */
function conBase(local) {
  const archivo = path.join(RAIZ, "base.json");
  if (!fs.existsSync(archivo)) return local;
  const base = JSON.parse(fs.readFileSync(archivo, "utf8"));
  const juntar = (a, b) => [...new Set([...(a || []), ...(b || [])])];
  return {
    ...local,
    modulos: juntar(local.modulos, base.modulos),
    ajustes_posnic: { ...(base.ajustes_posnic || {}), ...(local.ajustes_posnic || {}) },
    menu_ocultar: juntar(base.menu_ocultar, local.menu_ocultar),
    pestanas_ocultar: juntar(base.pestanas_ocultar, local.pestanas_ocultar),
    funciones_ocultar: juntar(base.funciones_ocultar, local.funciones_ocultar),
  };
}

/* Todos los comercios, para elegir en qué local entrar (pantalla de login y barra).
 *
 * Cada comercio corre en su propio proceso y su propia base, en su puerto
 * (local.json -> "puerto"). La dirección sale de la plantilla de base.json ->
 * "direccion_locales" (o la variable SLATT_DIRECCION_LOCALES), con {id} y {puerto}.
 * En la PC: http://{id}.localhost:{puerto}. Cada comercio en su propio nombre
 * (honeywhale.localhost, globaltech.localhost) hace que el navegador guarde la
 * sesión de cada uno por separado. En el servidor: https://{id}.slatt.com.ar. */
function direccionLocales() {
  const archivo = path.join(RAIZ, "base.json");
  const base = fs.existsSync(archivo)
    ? JSON.parse(fs.readFileSync(archivo, "utf8"))
    : {};
  return (
    (process.env.SLATT_DIRECCION_LOCALES || "").trim() ||
    base.direccion_locales ||
    "http://{id}.localhost:{puerto}"
  );
}

function todosLosLocales() {
  const plantilla = direccionLocales();
  return fs
    .readdirSync(LOCALES)
    .filter((d) => fs.existsSync(path.join(LOCALES, d, "local.json")))
    .map((d) => {
      const l = JSON.parse(
        fs.readFileSync(path.join(LOCALES, d, "local.json"), "utf8"),
      );
      const id = l.id || d;
      if (plantilla.includes("{puerto}") && !l.puerto) return null;
      return {
        id,
        nombre: l.nombre || id,
        logo: l.logo ? `/slatt/locales/${id}/${l.logo}` : null,
        url: plantilla
          .replace(/\{id\}/g, id)
          .replace(/\{puerto\}/g, String(l.puerto || "")),
      };
    })
    .filter(Boolean);
}

/* Lo que el navegador necesita saber del local: sin nada interno. */
function localPublico(local) {
  return {
    id: local.id,
    nombre: local.nombre,
    nombre_corto: local.nombre_corto || local.nombre,
    logo: local.logo ? `/slatt/locales/${local.id}/${local.logo}` : null,
    // Logo para la barra de arriba, si el normal no se ve sobre su color.
    logo_barra: local.logo_barra
      ? `/slatt/locales/${local.id}/${local.logo_barra}`
      : null,
    tienda: local.tienda || {},
    zona_horaria: local.zona_horaria || null,
    modulos: local.modulos || [],
    categorias: local.categorias || [],
    menu_ocultar: local.menu_ocultar || [],
    pestanas_ocultar: local.pestanas_ocultar || [],
    funciones_ocultar: local.funciones_ocultar || [],
    tema: local.tema || null,
    colores: local.colores || null,
    nombre_barra: local.nombre_barra || null,
    inicio: local.inicio || null,
    barra: local.barra || [],
    traducciones: local.traducciones || {},
  };
}

/**
 * Engancha Slatt en la app Express de Posnic. Se llama desde api/app.js,
 * antes de montar /api, para que las rutas de los módulos queden bajo /api/slatt.
 *
 * `base` trae lo que los módulos usan de Posnic (express, el login, la base),
 * así esta carpeta no depende de dónde están instalados los paquetes.
 */
function montar(app, base) {
  const { express } = base;
  let local;
  try {
    local = cargarLocal();
  } catch (e) {
    console.error("[slatt] " + e.message);
    return;
  }
  if (!local) {
    console.warn("[slatt] no hay ningún local configurado en slatt/locales");
    return;
  }

  // Archivos de pantalla: el cargador, los módulos y el logo del local.
  app.use(
    "/slatt/front",
    express.static(path.join(RAIZ, "front"), { maxAge: 0 }),
  );
  // Imagen de la pantalla de espera del local activo, en una dirección fija
  // (slatt/front/precarga.css no sabe en qué local está). local.json -> "espera"
  // (un SVG que se anima solo); si no tiene, el logo del local.
  app.get("/slatt/espera", (req, res) => {
    const nombre = local.espera || local.logo;
    const propio = nombre && path.join(LOCALES, local.id, nombre);
    const archivo =
      propio && fs.existsSync(propio)
        ? propio
        : path.join(RAIZ, "..", "frontend", "static", "images", "logo", "slatt-icono.png");
    res.set("Cache-Control", "no-cache");
    res.sendFile(archivo);
  });
  // De la carpeta de los locales solo salen imágenes (el logo): ahí también están
  // local.json y los datos de migración, que no se publican.
  const soloImagenes = express.static(LOCALES, { maxAge: 0, index: false });
  app.use("/slatt/locales", (req, res, next) => {
    if (!/\.(png|jpe?g|svg|webp|ico|gif)$/i.test(req.path)) {
      return res.status(404).end();
    }
    return soloImagenes(req, res, next);
  });
  for (const nombre of local.modulos || []) {
    const dir = path.join(MODULOS, nombre);
    if (!fs.existsSync(dir)) {
      console.error(
        `[slatt] el local "${local.id}" pide el módulo "${nombre}" pero no existe`,
      );
      continue;
    }
    app.use(
      `/slatt/modulos/${nombre}`,
      express.static(path.join(dir, "pantalla"), { maxAge: 0 }),
    );
  }

  // API de Slatt.
  const api = express.Router();
  api.use(express.json({ limit: "15mb" }));
  api.get("/local", (req, res) =>
    res.json({ type: "success", data: localPublico(local) }),
  );
  // Lista de comercios para el selector. No necesita sesión: se usa en el login.
  api.get("/locales", (req, res) => {
    try {
      const lista = todosLosLocales().map((l) => ({
        ...l,
        actual: l.id === local.id,
      }));
      res.json({ type: "success", data: lista });
    } catch (e) {
      res.status(500).json({ type: "error", message: e.message });
    }
  });
  api.use("/aplicar", require("./aplicar")({ ...base, local }));
  for (const nombre of local.modulos || []) {
    const archivo = path.join(MODULOS, nombre, "api.js");
    if (!fs.existsSync(archivo)) continue;
    api.use(`/${nombre}`, require(archivo)({ ...base, local }));
  }
  app.use("/api/slatt", api);

  console.log(
    `[slatt] local activo: ${local.nombre} (${local.id}) · módulos: ${(local.modulos || []).join(", ") || "ninguno"}`,
  );
}

module.exports = { montar, cargarLocal, localActivoId, conBase, todosLosLocales };
