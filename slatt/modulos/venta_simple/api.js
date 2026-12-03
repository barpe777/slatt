"use strict";
/*
 * Módulo VENTA SIMPLE
 *
 * Deja la pantalla de cobro de Posnic con lo justo (forma de pago) y agrega
 * "Persona que entrega": quién del local hizo la venta.
 *
 *   GET  /api/slatt/venta_simple/personas   usuarios activos del local, para elegir
 *   POST /api/slatt/venta_simple/entrega    { venta_id, usuario_id }  la guarda en la venta
 *
 * Se guarda en la venta de Posnic (colección "sales") como
 *   persona_entrega: { id, nombre }
 */

module.exports = function ventaSimple({
  express,
  protect,
  BaseModel,
  ObjectId,
}) {
  const router = express.Router();
  router.use(protect);

  const db = () => BaseModel.getDb();
  const oid = (v) =>
    v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null;
  const ok = (res, data) => res.json({ type: "success", data });
  const error = (res, codigo, message) =>
    res.status(codigo).json({ type: "error", message });

  const nombreDe = (u) =>
    [u.firstname, u.lastname].filter(Boolean).join(" ").trim() ||
    u.username ||
    "";

  async function personas(req) {
    const filtro = {
      activate: true,
      usertype: { $ne: "api" },
      del_status: { $nin: [1, "1", true] },
    };
    if (req.user && req.user.license) filtro.license = req.user.license;
    const lista = await (
      await db()
    )
      .collection("users")
      .find(filtro)
      .project({ firstname: 1, lastname: 1, username: 1 })
      .toArray();
    return lista
      .map((u) => ({ id: String(u._id), nombre: nombreDe(u) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }

  router.get("/personas", async (req, res) => {
    ok(res, {
      personas: await personas(req),
      yo: req.user ? String(req.user._id) : null,
    });
  });

  router.post("/entrega", async (req, res) => {
    const { venta_id, usuario_id } = req.body || {};
    const vid = oid(venta_id);
    if (!vid) return error(res, 400, "Venta inválida.");
    const persona = (await personas(req)).find(
      (p) => p.id === String(usuario_id),
    );
    if (!persona) return error(res, 400, "Elegí quién entrega.");
    const filtro = { _id: vid };
    if (req.user && req.user.license) filtro.license = req.user.license;
    const r = await (
      await db()
    )
      .collection("sales")
      .updateOne(filtro, { $set: { persona_entrega: persona } });
    if (!r.matchedCount) return error(res, 404, "No encontré esa venta.");
    ok(res, persona);
  });

  return router;
};
