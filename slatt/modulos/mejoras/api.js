"use strict";
/*
 * Módulo MEJORAS Y QUEJAS (API).  Rutas bajo /api/slatt/mejoras
 *
 * Los empleados le escriben al dueño: algo que anda mal, una queja o una idea.
 *
 *   POST  /api/slatt/mejoras          { texto }      cualquier usuario con sesión
 *   GET   /api/slatt/mejoras/mias                    lo que mandó el usuario
 *   GET   /api/slatt/mejoras                         todo lo del comercio (solo admin)
 *   PUT   /api/slatt/mejoras/:id      { estado }     Nueva / Vista / Resuelta (solo admin)
 *
 * Colección MongoDB: "slatt_mejoras", en la base del comercio. Cada mensaje guarda
 * también el comercio (local.json -> id y nombre), así se distinguen honeywhale,
 * globaltech, etc. aunque algún día se junten en un solo lugar.
 */

const ESTADOS = ["Nueva", "Vista", "Resuelta"];
const MAX = 2000;

module.exports = function mejoras({ express, protect, BaseModel, ObjectId, local }) {
  const router = express.Router();
  router.use(protect);

  const col = async () => (await BaseModel.getDb()).collection("slatt_mejoras");
  const oid = (v) =>
    v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null;
  const esAdmin = (req) =>
    ["super_admin", "admin"].includes((req.user || {}).usertype);
  const ok = (res, data, message = "") =>
    res.json({ type: "success", message, data });
  const error = (res, status, message) =>
    res.status(status).json({ type: "error", message, data: null });
  const nombreDe = (u) =>
    [u.firstname, u.lastname].filter(Boolean).join(" ").trim() ||
    u.username ||
    "";
  const paraPantalla = (m) => ({
    id: String(m._id),
    texto: m.texto,
    fecha: m.fecha,
    estado: m.estado,
    usuario: (m.usuario && m.usuario.nombre) || "",
    comercio: m.comercio_nombre || m.comercio || "",
  });
  const delComercio = (req) => {
    const f = { comercio: local.id };
    if (req.user && req.user.license) f.license = req.user.license;
    return f;
  };

  router.post("/", async (req, res) => {
    const texto = String((req.body || {}).texto || "").trim();
    if (!texto) return error(res, 400, "Escribí algo antes de enviar.");
    if (texto.length > MAX)
      return error(res, 400, `Es muy largo: hasta ${MAX} letras.`);
    const u = req.user || {};
    const doc = {
      ...delComercio(req),
      comercio_nombre: local.nombre_corto || local.nombre || local.id,
      texto,
      estado: "Nueva",
      fecha: new Date(),
      usuario: {
        id: u._id ? String(u._id) : "",
        username: u.username || "",
        nombre: nombreDe(u),
      },
    };
    const r = await (await col()).insertOne(doc);
    ok(res, paraPantalla({ ...doc, _id: r.insertedId }), "¡Gracias! Ya le llegó al dueño.");
  });

  router.get("/mias", async (req, res) => {
    const u = req.user || {};
    const filas = await (await col())
      .find({ ...delComercio(req), "usuario.id": u._id ? String(u._id) : "-" })
      .sort({ fecha: -1 })
      .limit(50)
      .toArray();
    ok(res, filas.map(paraPantalla));
  });

  router.get("/", async (req, res) => {
    if (!esAdmin(req)) return error(res, 403, "Solo el administrador ve los mensajes.");
    const filtro = delComercio(req);
    if (ESTADOS.includes(req.query.estado)) filtro.estado = req.query.estado;
    const filas = await (await col())
      .find(filtro)
      .sort({ fecha: -1 })
      .limit(300)
      .toArray();
    ok(res, filas.map(paraPantalla));
  });

  router.put("/:id", async (req, res) => {
    if (!esAdmin(req)) return error(res, 403, "Solo el administrador puede cambiar el estado.");
    const id = oid(req.params.id);
    const estado = (req.body || {}).estado;
    if (!id || !ESTADOS.includes(estado)) return error(res, 400, "Datos inválidos.");
    const r = await (await col()).updateOne(
      { ...delComercio(req), _id: id },
      { $set: { estado, actualizado: new Date() } },
    );
    if (!r.matchedCount) return error(res, 404, "No encontré ese mensaje.");
    ok(res, { id: String(id), estado });
  });

  return router;
};

module.exports.ESTADOS = ESTADOS;
