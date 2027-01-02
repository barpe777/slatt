"use strict";
/*
 * Módulo CLIENTE EN LA VENTA
 *
 * En la pantalla de venta, el recuadro "¿Quién compra?" busca un cliente ya cargado
 * o carga uno nuevo (nombre, apellido, DNI, celular, mail y dirección). La venta de
 * Posnic queda guardada con ese cliente (customer_id), así se sabe quién compró cada
 * producto y la garantía sale con sus datos.
 *
 *   GET  /api/slatt/cliente_venta/buscar?q=   clientes que coinciden (nombre, DNI, teléfono, mail)
 *   GET  /api/slatt/cliente_venta/:id         un cliente (para mostrar su DNI y celular)
 *   POST /api/slatt/cliente_venta              crea el cliente (si el DNI ya existe, devuelve ese)
 *
 * Los clientes se guardan en la colección "customers" de Posnic, con:
 *   documento, nombre, apellido y tipo_consumidor (hoy siempre "Consumidor final" si
 *   no se elige otro: Slatt no factura, queda por si algún día se usa).
 */

const TIPOS = ["Consumidor final", "Responsable inscripto", "Monotributista"];

function texto(v, max = 100) {
  return String(v == null ? "" : v)
    .trim()
    .slice(0, max);
}
const digitos = (s) => String(s || "").replace(/\D/g, "");
const escaparRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function paraPantalla(c) {
  return {
    id: String(c._id),
    nombre_completo: c.name || "",
    nombre: c.nombre || "",
    apellido: c.apellido || "",
    razon_social: c.razon_social || "",
    documento: c.documento || "",
    telefono: c.phone || "",
    email: c.email || "",
    direccion: c.address || "",
    tipo_consumidor: c.tipo_consumidor || "Consumidor final",
    // Lo que la venta de Posnic necesita para asociar el cliente (PosnicPro.sales.applyCustomerPick).
    posnic: {
      id: String(c._id),
      name: c.name || "",
      phone: c.phone || "",
      email: c.email || "",
      address: c.address || "",
      state: c.state || "",
      country: c.country || "",
      gst_type: c.gst_type || "consumer",
      gst_number: c.gst_number || "",
      partial_balance: c.partial_balance || false,
      balance: c.balance || 0,
      category_id: c.category_id ? String(c.category_id) : "",
    },
  };
}

/* Inserta un cliente copiando la forma del genérico del local, para que Posnic lo
   trate como uno más. */
async function nuevoCliente(col, ObjectId, usuario, datos) {
  const molde = (await col.findOne({ name: /walk-?in/i })) || {};
  const u = usuario || {};
  const uid = u._id && ObjectId.isValid(String(u._id)) ? new ObjectId(String(u._id)) : u._id;
  const ahora = new Date();
  const doc = {
    branch_id: molde.branch_id,
    branch_name: molde.branch_name || "",
    license: molde.license,
    observaciones: "",
    city: "",
    country: molde.country || "Argentina",
    country_id: molde.country_id || "",
    sortname: molde.sortname || "AR",
    state: molde.state || "",
    gst: "disable",
    gst_number: "",
    gst_type: "consumer",
    partial_balance: false,
    balance: 0,
    date: ahora,
    created_date: ahora,
    updated_date: ahora,
    created_by: u.username,
    created_by_id: uid,
    updated_by: u.username,
    updated_by_id: uid,
    ...datos,
  };
  const r = await col.insertOne(doc);
  return { ...doc, _id: r.insertedId };
}

module.exports = function clienteVenta({
  express,
  protect,
  BaseModel,
  ObjectId,
}) {
  const router = express.Router();
  router.use(protect);
  const ok = (res, data, message = "") =>
    res.json({ type: "success", message, data });
  const error = (res, status, message) =>
    res.status(status).json({ type: "error", message, data: null });
  // Ver clientes pide permiso de lectura de clientes; crear, de escritura.
  router.use((req, res, next) => {
    const u = req.user || {};
    if (["super_admin", "admin"].includes(u.usertype)) return next();
    const c = (u.access && u.access.customer) || {};
    const ok = req.method === "GET" ? c.read || c.write : c.write;
    if (ok === true) return next();
    return error(res, 403, "No tenés permiso para manejar clientes.");
  });
  const clientes = async () =>
    (await BaseModel.getDb()).collection("customers");

  router.get("/tipos", (req, res) => ok(res, TIPOS));

  router.get("/buscar", async (req, res) => {
    const q = texto(req.query.q, 60);
    if (!q) return ok(res, []);
    const rx = new RegExp(escaparRx(q), "i");
    const or = [{ name: rx }, { documento: rx }, { phone: rx }, { email: rx }];
    if (digitos(q).length >= 5)
      or.push({ documento: new RegExp(digitos(q).split("").join("\\D*")) });
    const filas = await (
      await clientes()
    )
      .find({
        $and: [
          { $or: or },
          { name: { $not: /walk-?in/i } },
          { del_status: { $nin: [1, "1", true] } },
        ],
      })
      .sort({ name: 1 })
      .limit(20)
      .toArray();
    ok(res, filas.map(paraPantalla));
  });

  router.get("/:id", async (req, res) => {
    const id = ObjectId.isValid(String(req.params.id))
      ? new ObjectId(String(req.params.id))
      : null;
    if (!id) return error(res, 400, "Cliente inválido.");
    const c = await (await clientes()).findOne({
      _id: id,
      del_status: { $nin: [1, "1", true] },
    });
    if (!c) return error(res, 404, "No encontré ese cliente.");
    ok(res, paraPantalla(c));
  });

  router.post("/", async (req, res) => {
    const b = req.body || {};
    const nombre = texto(b.nombre, 60);
    const apellido = texto(b.apellido, 60);
    const dni = texto(b.dni, 20);
    const email = texto(b.email, 100);
    const telefono = texto(b.telefono, 30);
    const direccion = texto(b.direccion, 150);
    const tipo = TIPOS.includes(b.tipo_consumidor)
      ? b.tipo_consumidor
      : TIPOS[0];
    if (!nombre || !apellido)
      return error(res, 400, "Completá nombre y apellido.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return error(res, 400, "El mail no es válido.");

    const col = await clientes();
    // Mismo DNI = mismo cliente: no se duplica.
    if (digitos(dni)) {
      const conDoc = await col
        .find({
          documento: { $exists: true, $ne: "" },
          del_status: { $nin: [1, "1", true] },
        })
        .toArray();
      const igual = conDoc.find((x) => digitos(x.documento) === digitos(dni));
      if (igual)
        return ok(
          res,
          { ...paraPantalla(igual), ya_existia: true },
          "Ese DNI ya estaba cargado: se usa ese cliente.",
        );
    }

    const doc = await nuevoCliente(col, ObjectId, req.user, {
      name: `${nombre} ${apellido}`,
      nombre,
      apellido,
      documento: dni,
      tipo_consumidor: tipo,
      email,
      phone: telefono,
      address: direccion,
    });
    ok(res, paraPantalla(doc), "Cliente creado.");
  });

  return router;
};

module.exports.TIPOS = TIPOS;
module.exports.paraPantalla = paraPantalla;
module.exports.nuevoCliente = nuevoCliente;
