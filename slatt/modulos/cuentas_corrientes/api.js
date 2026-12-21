"use strict";
/*
 * Módulo CUENTAS CORRIENTES (API).  Rutas bajo /api/slatt/cuentas_corrientes
 *
 * Una cuenta por cliente, con sus movimientos: lo que compró o quedó debiendo
 * (suma) y lo que pagó (resta), cada uno con su fecha. La ve cualquiera con sesión;
 * borrar un movimiento, solo los jefes.
 *
 *   GET  /                              cuentas con su saldo (y se ponen al día con las ventas)
 *   POST /                              { nombre, telefono, cliente }  nueva cuenta
 *   GET  /:id                           una cuenta con todos sus movimientos y el saldo
 *   POST /:id/deuda   { monto, detalle, fecha }        cargar una deuda a mano
 *   POST /:id/pago    { monto, medio, detalle, fecha } anotar un pago
 *   POST /:id/borrar  { mov }                          (jefes) borrar una deuda a mano o
 *                                                      un pago que no se usó en ventas
 *
 * Con las ventas: una venta con cliente que no se pagó entera suma su saldo a la
 * cuenta de ese cliente (se crea si no existe). Un pago anotado acá salda primero
 * las ventas más viejas que deben (igual que "Cobrar" en Señas y reservas) y el
 * resto queda a favor de la cuenta. Un cobro hecho desde Señas y reservas aparece
 * acá como pago. Si la fecha del pago es hoy, entra en la caja abierta.
 *
 * Colecciones propias: slatt_cuentas y slatt_cuenta_movs (por comercio, con license).
 */
const reporte = require("../reporte_dia/api.js")._interno;
const cv = require("../caja_ventas/api.js")._interno;

const PROCESOS_VENTA = ["Add", "Edit", "PartialReturn", "FullReturn"];
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const limpio = (s, max) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);
const esDia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

module.exports = function cuentasCorrientes({ express, protect, BaseModel, ObjectId, local }) {
  const router = express.Router();
  router.use(protect);
  const zona = local.zona_horaria || process.env.DEFAULT_TIMEZONE || "America/Argentina/Buenos_Aires";
  const ok = (res, data) => res.json({ type: "success", message: "", data });
  const error = (res, status, message) => res.status(status).json({ type: "error", message, data: null });
  const falla = (res, e, que) => {
    if (e && e.status) return error(res, e.status, e.message);
    console.error("[slatt] cuentas_corrientes/" + que + ":", e);
    return error(res, 500, "No se pudo: " + (e && e.message));
  };
  const jefe = (req) => reporte.esJefe(req.user, reporte.listaJefes(local));
  const db = () => BaseModel.getDb();
  const idDe = (s) => (ObjectId.isValid(String(s || "")) ? new ObjectId(String(s)) : null);
  const usuario = (req) => (req.user && req.user.username) || "";
  const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  function licencia(req) {
    const lic = (req.user && req.user.license) || BaseModel.license;
    return lic && ObjectId.isValid(String(lic)) ? new ObjectId(String(lic)) : lic || null;
  }
  function delComercio(req) {
    const lic = (req.user && req.user.license) || BaseModel.license;
    if (!lic) return {};
    const v = [lic, String(lic)];
    if (ObjectId.isValid(String(lic))) v.push(new ObjectId(String(lic)));
    return { license: { $in: v } };
  }

  /* Fecha elegida (AAAA-MM-DD). Hoy: la hora de ahora. Otro día: mediodía de ese día. */
  function fechaDe(texto) {
    const t = String(texto || "").trim();
    if (!t || t === hoy()) return { fecha: new Date(), esHoy: true };
    if (!esDia(t)) throw Object.assign(new Error("Fecha inválida."), { status: 400 });
    if (t > hoy()) throw Object.assign(new Error("La fecha no puede ser después de hoy."), { status: 400 });
    const { inicio } = reporte.rangoDelDia(t, zona);
    return { fecha: new Date(inicio.getTime() + 12 * 3600000), esHoy: false };
  }

  async function cuentaDe(req, id) {
    const _id = idDe(id);
    if (!_id) throw Object.assign(new Error("Cuenta inválida."), { status: 400 });
    const c = await (await db()).collection("slatt_cuentas").findOne({ _id, ...delComercio(req) });
    if (!c) throw Object.assign(new Error("No encontré esa cuenta."), { status: 404 });
    return c;
  }

  /* ------------------------------------------- poner al día con las ventas */
  /* Ventas con cliente que deben (o debieron) plata: suman a la cuenta del cliente,
     y los cobros hechos desde Señas y reservas aparecen como pagos. */
  async function alDia(req) {
    const base = await db();
    const ventas = base.collection("sales");
    const cuentas = base.collection("slatt_cuentas");
    const movs = base.collection("slatt_cuenta_movs");
    const lista = await ventas
      .find(
        {
          ...delComercio(req),
          sale_process: { $in: PROCESOS_VENTA },
          payment_status: { $ne: "Cancelled" },
          deleted: { $ne: true },
          is_deleted: { $ne: true },
          customer_id: { $exists: true, $ne: null },
          $or: [
            { slatt_en_cuenta: { $exists: false }, payment_pending: { $gt: 0.005 } },
            { slatt_en_cuenta: { $exists: true }, slatt_cobros: { $elemMatch: { mov_id: { $exists: false } } } },
          ],
        },
        { projection: { wording_snapshot: 0, changes: 0, items: 0 } },
      )
      .limit(500)
      .toArray();
    for (const v of lista) {
      const cliente = String(v.customer_name || "").trim();
      if (/^walk-?in/i.test(cliente)) continue;
      let cuentaId = v.slatt_en_cuenta;
      if (!cuentaId) {
        let c = await cuentas.findOne({ ...delComercio(req), cliente_id: v.customer_id });
        if (!c) {
          const doc = { nombre: cliente || "Sin nombre", telefono: v.customer_phone || "", cliente_id: v.customer_id, creada: new Date(), creada_por: "venta", license: v.license };
          c = { ...doc, _id: (await cuentas.insertOne(doc)).insertedId };
        }
        cuentaId = c._id;
        const pagado = cv.pagosAlVender(v).reduce((s, p) => s + num(p.monto), 0);
        const total = num(v.sales_total != null ? v.sales_total : v.total);
        const debe = r2(Math.max(0, total - pagado));
        // Solo si nadie la sumó en el medio.
        const r = await ventas.updateOne({ _id: v._id, slatt_en_cuenta: { $exists: false } }, { $set: { slatt_en_cuenta: cuentaId } });
        if (!r.modifiedCount) continue;
        if (debe > 0)
          await movs.insertOne({
            cuenta_id: cuentaId,
            tipo: "compra",
            monto: debe,
            fecha: new Date(v.created_date || v.date),
            detalle: "Venta " + (v.sales_id || "") + (pagado ? " (pagó " + r2(pagado).toLocaleString("es-AR") + " en el momento)" : ""),
            venta_id: v._id,
            usuario: v.user_name || "",
            license: v.license,
          });
      }
      // Cobros hechos desde Señas y reservas.
      const cobros = v.slatt_cobros || [];
      for (let i = 0; i < cobros.length; i++) {
        const c = cobros[i];
        if (c.mov_id) continue;
        const mov = {
          cuenta_id: cuentaId,
          tipo: "pago",
          monto: r2(num(c.monto)),
          medio: c.medio,
          fecha: new Date(c.fecha),
          detalle: "Cobro de la venta " + (v.sales_id || ""),
          venta_id: v._id,
          desde_venta: true,
          usuario: c.usuario || "",
          license: v.license,
        };
        const ins = await movs.insertOne(mov);
        await ventas.updateOne({ _id: v._id }, { $set: { [`slatt_cobros.${i}.mov_id`]: ins.insertedId } });
      }
    }
  }

  async function saldos(req, ids) {
    const filtro = { ...delComercio(req) };
    if (ids) filtro.cuenta_id = { $in: ids };
    const filas = await (await db())
      .collection("slatt_cuenta_movs")
      .aggregate([
        { $match: filtro },
        {
          $group: {
            _id: "$cuenta_id",
            debe: { $sum: { $cond: [{ $eq: ["$tipo", "pago"] }, 0, "$monto"] } },
            pago: { $sum: { $cond: [{ $eq: ["$tipo", "pago"] }, "$monto", 0] } },
            ultimo: { $max: "$fecha" },
          },
        },
      ])
      .toArray();
    const m = new Map();
    for (const f of filas) m.set(String(f._id), { saldo: r2(f.debe - f.pago), ultimo: f.ultimo });
    return m;
  }

  /* --------------------------------------------------------------- lista */
  router.get("/", async (req, res) => {
    try {
      await alDia(req);
      const lista = await (await db()).collection("slatt_cuentas").find({ ...delComercio(req) }).toArray();
      const s = await saldos(req);
      const filas = lista
        .map((c) => {
          const x = s.get(String(c._id)) || { saldo: 0, ultimo: null };
          return {
            id: String(c._id),
            nombre: c.nombre,
            telefono: c.telefono || "",
            saldo: x.saldo,
            ultimo: x.ultimo ? cv.corta(cv.partesLocales(x.ultimo, zona)).split(" ")[0] : "",
            orden: x.ultimo ? new Date(x.ultimo).getTime() : new Date(c.creada).getTime(),
          };
        })
        .sort((a, b) => (b.saldo > 0) - (a.saldo > 0) || b.orden - a.orden);
      ok(res, {
        cuentas: filas,
        total_deben: r2(filas.reduce((t, c) => t + Math.max(0, c.saldo), 0)),
      });
    } catch (e) {
      falla(res, e, "lista");
    }
  });

  /* ---------------------------------------------------------- nueva cuenta */
  router.post("/", async (req, res) => {
    const nombre = limpio(req.body?.nombre, 80);
    const telefono = limpio(req.body?.telefono, 30);
    const cliente = idDe(req.body?.cliente);
    if (!nombre) return error(res, 400, "Poné el nombre.");
    try {
      const col = (await db()).collection("slatt_cuentas");
      if (cliente) {
        const ya = await col.findOne({ ...delComercio(req), cliente_id: cliente });
        if (ya) return ok(res, { id: String(ya._id), ya_existia: true });
      }
      const mismoNombre = await col.findOne({ ...delComercio(req), nombre: { $regex: "^" + nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", $options: "i" } });
      if (mismoNombre) return error(res, 409, "Ya hay una cuenta a nombre de " + mismoNombre.nombre + ".");
      const doc = { nombre, telefono, cliente_id: cliente, creada: new Date(), creada_por: usuario(req), license: licencia(req) };
      const ins = await col.insertOne(doc);
      ok(res, { id: String(ins.insertedId) });
    } catch (e) {
      falla(res, e, "nueva");
    }
  });

  /* Atar la cuenta al cliente de Posnic (para elegirla al vender). */
  router.post("/:id/cliente", async (req, res) => {
    const cliente = idDe(req.body?.cliente);
    if (!cliente) return error(res, 400, "Cliente inválido.");
    try {
      const c = await cuentaDe(req, req.params.id);
      if (c.cliente_id) return ok(res, { ya_tenia: true });
      await (await db()).collection("slatt_cuentas").updateOne({ _id: c._id }, { $set: { cliente_id: cliente } });
      ok(res, { atada: true });
    } catch (e) {
      falla(res, e, "cliente");
    }
  });

  /* ----------------------------------------------------------- una cuenta */
  router.get("/:id", async (req, res) => {
    try {
      await alDia(req);
      const c = await cuentaDe(req, req.params.id);
      const movs = await (await db()).collection("slatt_cuenta_movs").find({ cuenta_id: c._id, ...delComercio(req) }).sort({ fecha: 1, _id: 1 }).toArray();
      let saldo = 0;
      const filas = movs.map((m) => {
        const pago = m.tipo === "pago";
        saldo = r2(saldo + (pago ? -num(m.monto) : num(m.monto)));
        const clave = cv.partesLocales(m.fecha, zona);
        return {
          id: String(m._id),
          tipo: m.tipo,
          fecha: cv.corta(clave),
          dia: clave.slice(0, 10),
          monto: r2(num(m.monto)),
          medio: m.medio || "",
          detalle: m.detalle || "",
          usuario: m.usuario || "",
          saldo,
          borrable: m.tipo === "deuda" || (pago && !m.desde_venta && !(m.aplicado || []).length),
        };
      });
      ok(res, { id: String(c._id), nombre: c.nombre, telefono: c.telefono || "", saldo, movimientos: filas.reverse(), jefe: jefe(req) });
    } catch (e) {
      falla(res, e, "cuenta");
    }
  });

  /* ------------------------------------------------------------- deuda */
  router.post("/:id/deuda", async (req, res) => {
    const monto = cv.montoDe(req.body?.monto);
    const detalle = limpio(req.body?.detalle, 120);
    if (!(monto > 0)) return error(res, 400, "Poné cuánto debe.");
    if (!detalle) return error(res, 400, "Escribí de qué es la deuda.");
    try {
      const c = await cuentaDe(req, req.params.id);
      const { fecha } = fechaDe(req.body?.fecha);
      await (await db()).collection("slatt_cuenta_movs").insertOne({ cuenta_id: c._id, tipo: "deuda", monto, fecha, detalle, usuario: usuario(req), license: c.license });
      ok(res, { nombre: c.nombre });
    } catch (e) {
      falla(res, e, "deuda");
    }
  });

  /* -------------------------------------------------------------- pago */
  router.post("/:id/pago", async (req, res) => {
    const monto = cv.montoDe(req.body?.monto);
    const medio = limpio(req.body?.medio, 40);
    const detalle = limpio(req.body?.detalle, 120);
    if (!(monto > 0)) return error(res, 400, "Poné cuánto pagó.");
    if (!medio) return error(res, 400, "Elegí cómo pagó.");
    try {
      const base = await db();
      const c = await cuentaDe(req, req.params.id);
      const { fecha, esHoy } = fechaDe(req.body?.fecha);
      const u = req.user || {};
      // Si el pago es de hoy, entra en la caja abierta.
      let caja = null;
      if (esHoy) {
        const abiertas = await base
          .collection("cashregister")
          .find({ ...delComercio(req), register_status: { $in: ["Opened", "opened", "Open", "open"] } })
          .sort({ register_opendate: -1 })
          .toArray();
        caja = abiertas.find((x) => String(x.current_user_id) === String(u._id)) || abiertas.find((x) => !x.current_user_id) || null;
        if (!caja) return error(res, 409, "No hay ninguna caja abierta: abrí la caja primero (o poné la fecha del día que pagó).");
      }
      const movId = new ObjectId();
      // Salda primero las ventas más viejas de esta cuenta que deben.
      const ventas = base.collection("sales");
      const deben = await ventas
        .find({ ...delComercio(req), slatt_en_cuenta: c._id, payment_pending: { $gt: 0.005 }, payment_status: { $ne: "Cancelled" } })
        .sort({ date: 1 })
        .toArray();
      let queda = monto;
      const aplicado = [];
      for (const v of deben) {
        if (queda <= 0.005) break;
        const parte = r2(Math.min(queda, num(v.payment_pending)));
        const resto = r2(num(v.payment_pending) - parte);
        const cambios = {
          partial_balance: r2(num(v.partial_balance) + parte),
          payment_pending: resto,
          updated_date: new Date(),
          updated_by: usuario(req),
        };
        if (resto <= 0) cambios.payment_status = "Paid";
        if (!Array.isArray(v.slatt_pago_inicial)) cambios.slatt_pago_inicial = cv.pagosAlVender(v);
        const r = await ventas.updateOne(
          { _id: v._id, payment_pending: v.payment_pending },
          { $set: cambios, $push: { slatt_cobros: { fecha, monto: parte, medio, usuario: usuario(req), caja_id: caja && caja._id, caja: caja ? caja.register_name : "", mov_id: movId, desde_cuenta: true } } },
        );
        if (!r.matchedCount) continue;
        await base.collection("transaction").updateOne({ sale_id: v._id }, { $set: { pending: resto, updated_date: new Date() } });
        aplicado.push({ venta_id: v._id, numero: v.sales_id || "", monto: parte });
        queda = r2(queda - parte);
      }
      await base.collection("slatt_cuenta_movs").insertOne({
        _id: movId,
        cuenta_id: c._id,
        tipo: "pago",
        monto,
        medio,
        fecha,
        detalle: detalle || (aplicado.length ? "Pago de " + aplicado.map((a) => a.numero).join(", ") : "Pago a cuenta"),
        aplicado,
        caja_id: caja && caja._id,
        usuario: usuario(req),
        license: c.license,
      });
      if (caja)
        await base.collection("cashregister").updateOne(
          { _id: caja._id },
          {
            $push: {
              register_sales: {
                sales_id: aplicado.length ? aplicado[0].venta_id : null,
                sale_no: "Cuenta " + c.nombre,
                date: fecha,
                register_amount: monto,
                register_discount: 0,
                register_tax: 0,
                registerItems_return_total: 0,
                register_paymentmode: cv.medioPosnic(medio),
                multi_payment: {},
                slatt_cobro: true,
                slatt_cuenta: c._id,
              },
            },
          },
        );
      ok(res, { nombre: c.nombre, monto, caja: caja ? caja.register_name : "", ventas: aplicado.map((a) => a.numero) });
    } catch (e) {
      falla(res, e, "pago");
    }
  });

  /* ------------------------------------------------- borrar un movimiento */
  router.post("/:id/borrar", async (req, res) => {
    if (!jefe(req)) return error(res, 403, "Borrar movimientos es solo para los jefes.");
    try {
      const base = await db();
      const c = await cuentaDe(req, req.params.id);
      const _id = idDe(req.body?.mov);
      const m = _id && (await base.collection("slatt_cuenta_movs").findOne({ _id, cuenta_id: c._id }));
      if (!m) return error(res, 404, "No encontré ese movimiento.");
      const pagoLibre = m.tipo === "pago" && !m.desde_venta && !(m.aplicado || []).length;
      if (m.tipo !== "deuda" && !pagoLibre)
        return error(res, 409, "Ese movimiento está atado a una venta: no se puede borrar desde acá.");
      await base.collection("slatt_cuenta_movs").deleteOne({ _id: m._id });
      if (m.caja_id)
        await base.collection("cashregister").updateOne({ _id: m.caja_id }, { $pull: { register_sales: { slatt_cuenta: c._id, date: m.fecha, register_amount: m.monto } } });
      ok(res, { borrado: true });
    } catch (e) {
      falla(res, e, "borrar");
    }
  });

  return router;
};

/* Para los reportes de caja_ventas: pagos de cuentas que no salen de una venta. */
module.exports.pagosDeCuentas = async function pagosDeCuentas(base, filtroComercio, inicio, fin) {
  return base
    .collection("slatt_cuenta_movs")
    .aggregate([
      { $match: { ...filtroComercio, tipo: "pago", desde_venta: { $ne: true }, fecha: { $gte: inicio, $lt: fin } } },
      { $lookup: { from: "slatt_cuentas", localField: "cuenta_id", foreignField: "_id", as: "cuenta" } },
    ])
    .toArray();
};
