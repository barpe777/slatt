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
 * El local activo sale de la variable SLATT_LOCAL (api/.env). Si no está, se usa
 * el único local que haya en slatt/locales.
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
  return hay[0] || null;
}

function cargarLocal(id = localActivoId()) {
  if (!id) return null;
  const archivo = path.join(LOCALES, id, "local.json");
  if (!fs.existsSync(archivo))
    throw new Error(`Slatt: no existe el local "${id}" (${archivo})`);
  const local = JSON.parse(fs.readFileSync(archivo, "utf8"));
  local.id = local.id || id;
  return local;
}

/* Lo que el navegador necesita saber del local: sin nada interno. */
function localPublico(local) {
  return {
    id: local.id,
    nombre: local.nombre,
    nombre_corto: local.nombre_corto || local.nombre,
    logo: local.logo ? `/slatt/locales/${local.id}/${local.logo}` : null,
    tienda: local.tienda || {},
    modulos: local.modulos || [],
    categorias: local.categorias || [],
    menu_ocultar: local.menu_ocultar || [],
    pestanas_ocultar: local.pestanas_ocultar || [],
    tema: local.tema || null,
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

module.exports = { montar, cargarLocal, localActivoId };
