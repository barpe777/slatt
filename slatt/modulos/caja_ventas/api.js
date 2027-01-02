"use strict";
/*
 * Módulo CAJA Y VENTAS (API).  Rutas bajo /api/slatt/caja_ventas
 *
 * Lo que Slatt suma a la caja y a las ventas de Posnic, igual en todos los locales:
 *
 *   GET  /acceso                         { jefe, admin }                  cualquiera con sesión
 *   GET  /ventas?desde&hasta             listado: qué se vendió, a qué hora, cómo se pagó
 *   GET  /abiertas                       señadas y reservadas que siguen abiertas
 *   POST /entrega { venta, estado }      "pendiente" (se lleva después: reservada) o "entregado"
 *   POST /cobrar { venta, monto, medio, se_lo_lleva }
 *        Cobra el saldo (o una parte) de una venta señada o a cuenta corriente. Entra
 *        en la caja abierta del que cobra, con su medio de pago.
 *   GET  /reporte?desde&hasta            (jefes) completas, reservadas, señadas y lo
 *                                        cobrado de cuenta corriente
 *   GET  /dinero?desde&hasta             (jefes) cada movimiento de plata: hora, entró o
 *                                        salió, cuánto y de dónde (efectivo, banco o vale)
 *   GET  /cajas?desde&hasta              (jefes) cajas de esos días, con sus movimientos
 *   POST /cajas/:id/movimiento { tipo, monto, detalle }   (jefes) gasto, retiro o ingreso
 *        olvidado en una caja anterior (también cerrada)
 *   POST /cajas/:id/apertura { monto }   (jefes) cambia la plata inicial de una caja
 *   POST /cajas/:id/venta { numero }     (jefes) pasa una venta a esa caja (la que se
 *        olvidaron de cargar ese día y se cargó después)
 *   GET  /libre                          la caja que se abrió sola y todavía no tomó nadie
 *   POST /siguiente { cerrada, retiro }  después de cerrar una caja: abre la siguiente
 *        con lo contado menos lo que se retira al cerrar (el retiro, solo jefes).
 *        Con { ver: true } solo dice cuánto quedó, sin abrir nada.
 *
 * Fechas: Posnic guarda la fecha de la venta como la hora del local leída con la zona
 * del servidor (ver hoja_dia). Las cajas y los cobros de Slatt guardan la hora real.
 * Para ordenar todo junto se pasa cada cosa a "hora del local" (texto AAAA-MM-DD HH:MM).
 *
 * Slatt no factura: esto es control interno.
 */
const reporte = require("../reporte_dia/api.js")._interno;
const garantias = require("../garantias/api.js");
/* Pagos de las cuentas corrientes (si el local no tiene ese módulo, la colección está vacía). */
async function pagosDeCuentas(base, filtro, inicio, fin) {
  try {
    return await require("../cuentas_corrientes/api.js").pagosDeCuentas(base, filtro, inicio, fin);
  } catch (e) {
    return [];
  }
}

const PROCESOS_VENTA = ["Add", "Edit", "PartialReturn", "FullReturn"];
const ABIERTA = ["Opened", "opened", "Open", "open"];

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const normal = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
const dos = (n) => String(n).padStart(2, "0");

/* Monto escrito como en Argentina ("15.000,50") o con punto decimal ("15000.5"). */
function montoDe(v) {
  if (typeof v === "number") return r2(v);
  let t = String(v == null ? "" : v).replace(/[$\s]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return r2(num(t));
}

/* Nombres de Posnic -> como los ve el local, y al revés para guardar. */
const NOMBRE_MEDIO = { cash: "Efectivo", card: "Tarjeta" };
const nombreMedio = (m) => NOMBRE_MEDIO[normal(m)] || String(m || "").trim() || "Sin medio";
const medioPosnic = (m) => (normal(m) === "efectivo" ? "Cash" : normal(m) === "tarjeta" ? "Card" : String(m).trim());

/* De dónde sale o adónde va la plata: efectivo, banco (tarjetas, transferencias,
   MercadoPago, QR) o vale (no es plata: es un cambio de mercadería). */
function origenDe(medio) {
  const m = normal(medio);
  if (m === "cash" || m.includes("efectivo")) return "efectivo";
  if (m.includes("vale")) return "vale";
  if (!m || m === "sin medio") return "sin medio";
  return "banco";
}

/* ----------------------------------------------------------------- fechas */

/* Día y hora del local de una fecha real (cajas, cobros de Slatt). */
function partesLocales(fecha, zona) {
  const p = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })
    .formatToParts(new Date(fecha))
    .forEach((x) => (p[x.type] = x.value));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
/* Día y hora del local de la fecha de una venta (ver arriba). */
function partesVenta(fecha) {
  const d = new Date(fecha);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
/* "AAAA-MM-DD HH:MM" -> "21/12 14:05" */
function corta(clave) {
  if (!clave) return "";
  const [d, h] = clave.split(" ");
  const [, m, dia] = d.split("-");
  return `${dia}/${m} ${h || ""}`.trim();
}
function hoy(zona) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
const esDia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

/* Rango pedido: desde/hasta (inclusive), de a lo sumo un año. Para ventas y para
   fechas reales. */
function rango(q, zona) {
  const desde = String(q.desde || q.fecha || "").trim() || hoy(zona);
  const hasta = String(q.hasta || "").trim() || desde;
  if (!esDia(desde) || !esDia(hasta)) throw Object.assign(new Error("Fecha inválida."), { status: 400 });
  if (hasta < desde) throw Object.assign(new Error("La fecha 'hasta' es anterior a 'desde'."), { status: 400 });
  if ((Date.parse(hasta) - Date.parse(desde)) / 864e5 > 366)
    throw Object.assign(new Error("Elegí un período de un año como máximo."), { status: 400 });
  const [a1, m1, d1] = desde.split("-").map(Number);
  const [a2, m2, d2] = hasta.split("-").map(Number);
  return {
    desde,
    hasta,
    ventas: { inicio: new Date(a1, m1 - 1, d1), fin: new Date(a2, m2 - 1, d2 + 1) },
    reales: { inicio: reporte.rangoDelDia(desde, zona).inicio, fin: reporte.rangoDelDia(hasta, zona).fin },
  };
}

/* ----------------------------------------------------------------- ventas */

/* Lo que se cobró en el momento de la venta, por medio de pago. Si después se cobró
   el saldo con Slatt, lo del momento quedó guardado en slatt_pago_inicial. */
function pagosAlVender(v) {
  if (Array.isArray(v.slatt_pago_inicial)) return v.slatt_pago_inicial.map((p) => ({ medio: p.medio, monto: r2(num(p.monto)) }));
  return reporte.cobrosDeVenta(v).map(([medio, monto]) => ({ medio: nombreMedio(medio), monto: r2(num(monto)) }));
}

function estadoDe(v) {
  const debe = r2(num(v.payment_pending));
  const entrega = v.slatt_entrega && v.slatt_entrega.estado;
  if (v.payment_status === "Unpaid" && !debe) return { id: "sin_cobrar", texto: "Sin cobrar" };
  if (debe > 0) return { id: "senada", texto: "Señada · debe " + debe.toLocaleString("es-AR") };
  if (entrega === "pendiente") return { id: "reservada", texto: "Reservada · sin entregar" };
  return { id: "completa", texto: "Completa" };
}

function filaVenta(v) {
  const clave = partesVenta(v.date);
  const pagos = pagosAlVender(v);
  const cobros = (v.slatt_cobros || []).map((c) => ({
    medio: c.medio,
    monto: r2(num(c.monto)),
    fecha: c.fecha,
    usuario: c.usuario || "",
  }));
  const estado = estadoDe(v);
  const cliente = String(v.customer_name || "").trim();
  return {
    id: String(v._id),
    numero: v.sales_id || "",
    clave,
    hora: corta(clave),
    cliente: /^walk-?in/i.test(cliente) ? "" : cliente,
    vendedor: v.user_name || v.created_by || "",
    articulos: (v.items || []).map((it) => ({
      nombre: String(it.item_name || "").trim(),
      cantidad: num(it.item_quantity) || 1,
      total: r2(num(it.total_amount != null ? it.total_amount : num(it.item_price) * (num(it.item_quantity) || 1))),
    })),
    total: r2(num(v.sales_total != null ? v.sales_total : v.total)),
    pagos,
    cobros,
    debe: r2(num(v.payment_pending)),
    estado: estado.id,
    estado_texto: estado.texto,
    entrega: (v.slatt_entrega && v.slatt_entrega.estado) || "",
    devuelto: r2(num(v.items_return_total)),
  };
}

/* ------------------------------------------------------------------ cajas */

/* Efectivo que tendría que haber (mismo cálculo que Posnic al cerrar). */
function esperadoDe(caja) {
  return reporte.resumenCaja({ ...caja, register_status: "Opened" }).esperado;
}

/* Vuelve a calcular lo guardado al cerrar, después de agregarle algo a una caja
   cerrada. Lo contado no cambia: cambia lo que tendría que haber y la diferencia. */
function recalculoCierre(caja) {
  if (String(caja.register_status || "").toLowerCase() !== "closed") return {};
  const esperado = esperadoDe(caja);
  const contado = caja.closing_counted == null ? null : num(caja.closing_counted);
  return { closing_expected: esperado, over_short: contado == null ? null : r2(contado - esperado) };
}

function clasificarMovimiento(m) {
  const sale = num(m.cashout_amount);
  const entra = num(m.cashin_amount);
  const texto = String(m.cashout_description || m.cashin_description || "").trim();
  if (sale) return { tipo: /^retiro/i.test(texto) ? "retiro" : "gasto", monto: r2(sale), detalle: texto.replace(/^(gasto|retiro)\s*:\s*/i, "") };
  if (entra) return { tipo: "ingreso", monto: r2(entra), detalle: texto.replace(/^ingreso\s*:\s*/i, "") };
  return null;
}

module.exports = function cajaVentas({ express, protect, BaseModel, ObjectId, local }) {
  const router = express.Router();
  router.use(protect);
  const zona = local.zona_horaria || process.env.DEFAULT_TIMEZONE || "America/Argentina/Buenos_Aires";
  const ok = (res, data) => res.json({ type: "success", message: "", data });
  const error = (res, status, message) => res.status(status).json({ type: "error", message, data: null });
  const falla = (res, e, que) => {
    if (e && e.status) return error(res, e.status, e.message);
    console.error("[slatt] caja_ventas/" + que + ":", e);
    return error(res, 500, "No se pudo: " + (e && e.message));
  };
  const jefe = (req) => reporte.esJefe(req.user, reporte.listaJefes(local));
  const soloJefes = (req, res, next) =>
    jefe(req) ? next() : error(res, 403, "Esto es solo para los jefes.");
  const db = () => BaseModel.getDb();
  /* Si el local marcó ese botón de la barra como "solo_jefes", el servidor también. */
  const soloJefesEnBarra = (ir) =>
    (local.barra || []).some((t) => [t, ...(t.botones || [])].some((b) => b.ir === ir && b.solo_jefes));

  function delComercio(req) {
    const f = {};
    const lic = (req.user && req.user.license) || BaseModel.license;
    if (lic) {
      const v = [lic, String(lic)];
      if (ObjectId.isValid(String(lic))) v.push(new ObjectId(String(lic)));
      f.license = { $in: v };
    }
    return f;
  }
  const idDe = (s) => (ObjectId.isValid(String(s || "")) ? new ObjectId(String(s)) : null);
  const ventaValida = { sale_process: { $in: PROCESOS_VENTA }, payment_status: { $ne: "Cancelled" }, deleted: { $ne: true }, is_deleted: { $ne: true } };

  async function ventasEntre(req, r) {
    return (await db())
      .collection("sales")
      .find({ ...delComercio(req), ...ventaValida, date: { $gte: r.inicio, $lt: r.fin } }, { projection: { wording_snapshot: 0, changes: 0 } })
      .sort({ date: -1 })
      .toArray();
  }
  async function cajasEntre(req, r) {
    return (await db())
      .collection("cashregister")
      .find({
        ...delComercio(req),
        register_opendate: { $lt: r.fin },
        $or: [
          { register_opendate: { $gte: r.inicio } },
          { register_closedate: { $gte: r.inicio, $lt: r.fin } },
          { register_status: { $in: ABIERTA } },
        ],
      })
      .sort({ register_opendate: -1 })
      .toArray();
  }
  async function cajaAbiertaDe(req) {
    const u = req.user || {};
    const abiertas = await (await db())
      .collection("cashregister")
      .find({ ...delComercio(req), register_status: { $in: ABIERTA } })
      .sort({ register_opendate: -1 })
      .toArray();
    return abiertas.find((c) => String(c.current_user_id) === String(u._id)) || abiertas.find((c) => !c.current_user_id) || null;
  }

  /* Señadas (deben plata) y reservadas (pagas, sin entregar), de cualquier día. */
  async function ventasAbiertas(req) {
    return (
      await (await db())
        .collection("sales")
        .find(
          {
            ...delComercio(req),
            ...ventaValida,
            $or: [{ payment_pending: { $gt: 0.005 } }, { "slatt_entrega.estado": "pendiente" }],
          },
          { projection: { wording_snapshot: 0, changes: 0 } },
        )
        .sort({ date: -1 })
        .limit(1000)
        .toArray()
    ).map(filaVenta);
  }

  /* Para la pantalla "Señas y reservas": la ve cualquiera (la vendedora cobra el
     saldo y entrega). */
  router.get("/abiertas", async (req, res) => {
    try {
      const filas = await ventasAbiertas(req);
      ok(res, { senadas: filas.filter((v) => v.estado === "senada"), reservadas: filas.filter((v) => v.estado === "reservada") });
    } catch (e) {
      falla(res, e, "abiertas");
    }
  });

  /* Una caja que se abrió sola al cerrar la anterior y todavía no tomó nadie. Si el
     usuario ya tiene su caja abierta, nada. */
  router.get("/libre", async (req, res) => {
    try {
      const u = req.user || {};
      const col = (await db()).collection("cashregister");
      const abiertas = await col.find({ ...delComercio(req), register_status: "Opened" }).sort({ register_opendate: -1 }).toArray();
      if (abiertas.some((c) => String(c.current_user_id || "") === String(u._id || "-"))) return ok(res, null);
      const libres = abiertas.filter((c) => !c.current_user_id && c.slatt_abierta_sola);
      const mia = libres.find((c) => c.slatt_abierta_sola.usuario === u.username) || libres[0];
      ok(res, mia ? { id: String(mia._id), register_id: String(mia.register_id), register_name: mia.register_name } : null);
    } catch (e) {
      falla(res, e, "libre");
    }
  });

  router.get("/acceso", (req, res) => {
    const u = req.user || {};
    const admin = ["super_admin", "admin"].includes(String(u.usertype || u.role || "").toLowerCase());
    ok(res, { jefe: jefe(req), admin });
  });

  /* ------------------------------------------------------ listado de ventas */
  router.get("/ventas", async (req, res) => {
    if (soloJefesEnBarra("listado_ventas") && !jefe(req)) return error(res, 403, "El listado de ventas es solo para los jefes.");
    try {
      const r = rango(req.query, zona);
      const ventas = await ventasEntre(req, r.ventas);
      ok(res, { desde: r.desde, hasta: r.hasta, ventas: ventas.map(filaVenta) });
    } catch (e) {
      falla(res, e, "ventas");
    }
  });

  /* ------------------------------------------------- reservada / entregada */
  router.post("/entrega", async (req, res) => {
    const estado = String(req.body?.estado || "");
    const id = idDe(req.body?.venta);
    if (!id) return error(res, 400, "Falta la venta.");
    if (!["pendiente", "entregado"].includes(estado)) return error(res, 400, "Estado inválido.");
    try {
      const u = req.user || {};
      const r = await (await db())
        .collection("sales")
        .updateOne(
          { _id: id, ...delComercio(req) },
          { $set: { slatt_entrega: { estado, fecha: new Date(), usuario: u.username || "" } } },
        );
      if (!r.matchedCount) return error(res, 404, "No encontré la venta.");
      if (estado === "entregado") await garantias.marcarEntregadas(await db(), id);
      ok(res, { estado });
    } catch (e) {
      falla(res, e, "entrega");
    }
  });

  /* ------------------------------------- cobrar saldo (seña / cuenta corriente) */
  router.post("/cobrar", async (req, res) => {
    const id = idDe(req.body?.venta);
    const monto = montoDe(req.body?.monto);
    const medio = String(req.body?.medio || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (!id) return error(res, 400, "Falta la venta.");
    if (!(monto > 0)) return error(res, 400, "Poné cuánto paga.");
    if (!medio) return error(res, 400, "Elegí cómo paga.");
    try {
      const base = await db();
      const ventas = base.collection("sales");
      const v = await ventas.findOne({ _id: id, ...delComercio(req), ...ventaValida });
      if (!v) return error(res, 404, "No encontré la venta.");
      const debe = r2(num(v.payment_pending));
      if (!(debe > 0)) return error(res, 409, "Esa venta ya está paga.");
      if (monto > debe + 0.005) return error(res, 400, "Debe " + debe.toLocaleString("es-AR") + ": no se puede cobrar más que eso.");
      const caja = await cajaAbiertaDe(req);
      if (!caja) return error(res, 409, "No hay ninguna caja abierta: abrí la caja primero.");
      const u = req.user || {};
      const ahora = new Date();
      const queda = r2(debe - monto);
      const cobro = { fecha: ahora, monto, medio, usuario: u.username || "", caja_id: caja._id, caja: caja.register_name || "Caja" };
      const cambios = {
        partial_balance: r2(num(v.partial_balance) + monto),
        payment_pending: queda,
        updated_date: ahora,
        updated_by: u.username || "",
      };
      if (queda <= 0) cambios.payment_status = "Paid";
      if (!Array.isArray(v.slatt_pago_inicial)) cambios.slatt_pago_inicial = pagosAlVender(v);
      const seLoLleva = req.body?.se_lo_lleva === true || req.body?.se_lo_lleva === "true";
      if (seLoLleva) cambios.slatt_entrega = { estado: "entregado", fecha: ahora, usuario: u.username || "" };
      else if (queda <= 0 && !(v.slatt_entrega && v.slatt_entrega.estado === "entregado"))
        cambios.slatt_entrega = { estado: "pendiente", fecha: ahora, usuario: u.username || "" };
      // Solo si nadie cobró en el medio (dos pestañas a la vez).
      const r = await ventas.updateOne(
        { _id: v._id, payment_pending: v.payment_pending },
        { $set: cambios, $push: { slatt_cobros: cobro } },
      );
      if (!r.matchedCount) return error(res, 409, "La venta cambió mientras cobrabas: volvé a abrirla.");
      if (seLoLleva) await garantias.marcarEntregadas(base, v._id);
      await base.collection("transaction").updateOne({ sale_id: v._id }, { $set: { pending: queda, updated_date: ahora } });
      // Entra a la caja como un cobro más, con su medio de pago.
      await base.collection("cashregister").updateOne(
        { _id: caja._id },
        {
          $push: {
            register_sales: {
              sales_id: v._id,
              sale_no: v.sales_id || "",
              date: ahora,
              register_amount: monto,
              register_discount: 0,
              register_tax: 0,
              registerItems_return_total: 0,
              register_paymentmode: medioPosnic(medio),
              multi_payment: {},
              slatt_cobro: true,
            },
          },
        },
      );
      ok(res, { numero: v.sales_id, cobrado: monto, debe: queda, caja: cobro.caja });
    } catch (e) {
      falla(res, e, "cobrar");
    }
  });

  /* ------------------------------------------------------ reporte de ventas */
  router.get("/reporte", soloJefes, async (req, res) => {
    try {
      const r = rango(req.query, zona);
      const base = await db();
      const enRango = (await ventasEntre(req, r.ventas)).map(filaVenta);
      // Reservadas y señadas: todas las que siguen abiertas, sean del día que sean.
      const abiertas = await ventasAbiertas(req);

      // Lo que entró de cuenta corriente en el período: los cobros hechos con Slatt
      // y la plata cargada a la cuenta del cliente desde Posnic (esa no dice el medio).
      const cobrosCC = [];
      const conCobros = await base
        .collection("sales")
        .find({ ...delComercio(req), "slatt_cobros.fecha": { $gte: r.reales.inicio, $lt: r.reales.fin } }, { projection: { sales_id: 1, customer_name: 1, slatt_cobros: 1 } })
        .toArray();
      for (const v of conCobros)
        for (const c of v.slatt_cobros || []) {
          if (c.desde_cuenta) continue; // va abajo, como pago de la cuenta
          const f = new Date(c.fecha);
          if (f < r.reales.inicio || f >= r.reales.fin) continue;
          const clave = partesLocales(f, zona);
          cobrosCC.push({ clave, hora: corta(clave), numero: v.sales_id || "", cliente: v.customer_name || "", medio: c.medio, monto: r2(num(c.monto)), usuario: c.usuario || "" });
        }
      const cargas = await base
        .collection("transaction")
        .find({ ...delComercio(req), type: "in", date: { $gte: r.reales.inicio, $lt: r.reales.fin } })
        .toArray();
      for (const t of cargas) {
        const clave = partesLocales(t.date, zona);
        cobrosCC.push({ clave, hora: corta(clave), numero: "", cliente: t.customer_name || "", medio: "Sin medio (cargado a la cuenta)", monto: r2(num(t.amount)), usuario: "" });
      }
      for (const m of await pagosDeCuentas(base, delComercio(req), r.reales.inicio, r.reales.fin)) {
        const clave = partesLocales(m.fecha, zona);
        const cuenta = (m.cuenta && m.cuenta[0]) || {};
        cobrosCC.push({ clave, hora: corta(clave), numero: (m.aplicado || []).map((a) => a.numero).join(", "), cliente: cuenta.nombre || "", medio: m.medio, monto: r2(num(m.monto)), usuario: m.usuario || "" });
      }
      cobrosCC.sort((a, b) => (a.clave < b.clave ? 1 : -1));

      const suma = (l, f) => r2(l.reduce((s, x) => s + f(x), 0));
      const completas = enRango.filter((v) => v.estado === "completa");
      const reservadas = abiertas.filter((v) => v.estado === "reservada");
      const senadas = abiertas.filter((v) => v.estado === "senada");
      ok(res, {
        desde: r.desde,
        hasta: r.hasta,
        vendidas: { cantidad: enRango.length, total: suma(enRango, (v) => v.total) },
        completas: { ventas: completas, total: suma(completas, (v) => v.total) },
        reservadas: { ventas: reservadas, total: suma(reservadas, (v) => v.total) },
        senadas: { ventas: senadas, total: suma(senadas, (v) => v.total), debe: suma(senadas, (v) => v.debe) },
        cuenta_corriente: { cobros: cobrosCC, total: suma(cobrosCC, (c) => c.monto) },
      });
    } catch (e) {
      falla(res, e, "reporte");
    }
  });

  /* ------------------------------------------------------ reporte de dinero */
  router.get("/dinero", soloJefes, async (req, res) => {
    try {
      const r = rango(req.query, zona);
      const base = await db();
      const movs = [];
      const agregar = (clave, sentido, monto, medio, detalle, extra = {}) => {
        if (!(monto > 0)) return;
        movs.push({ clave, hora: corta(clave), sentido, monto: r2(monto), medio: nombreMedio(medio), origen: origenDe(medio), detalle, ...extra });
      };

      // Cobros en el momento de cada venta.
      for (const v of await ventasEntre(req, r.ventas)) {
        const clave = partesVenta(v.date);
        for (const p of pagosAlVender(v)) agregar(clave, "entro", p.monto, p.medio, "Venta " + (v.sales_id || ""), { usuario: v.user_name || "" });
      }
      // Saldos cobrados después (señas, cuenta corriente).
      const conCobros = await base
        .collection("sales")
        .find({ ...delComercio(req), "slatt_cobros.fecha": { $gte: r.reales.inicio, $lt: r.reales.fin } }, { projection: { sales_id: 1, slatt_cobros: 1 } })
        .toArray();
      for (const v of conCobros)
        for (const c of v.slatt_cobros || []) {
          if (c.desde_cuenta) continue; // va como pago de la cuenta
          const f = new Date(c.fecha);
          if (f < r.reales.inicio || f >= r.reales.fin) continue;
          agregar(partesLocales(f, zona), "entro", num(c.monto), c.medio, "Cobro de saldo " + (v.sales_id || ""), { usuario: c.usuario || "" });
        }
      // Pagos anotados en las cuentas corrientes.
      for (const m of await pagosDeCuentas(base, delComercio(req), r.reales.inicio, r.reales.fin)) {
        const cuenta = (m.cuenta && m.cuenta[0]) || {};
        agregar(partesLocales(m.fecha, zona), "entro", num(m.monto), m.medio, "Pago cuenta corriente · " + (cuenta.nombre || ""), { usuario: m.usuario || "" });
      }
      // Gastos, retiros e ingresos de las cajas, y lo que se retiró al cerrar.
      for (const caja of await cajasEntre(req, r.reales)) {
        const nombre = caja.register_name || "Caja";
        for (const m of caja.cashInOutDetail || []) {
          const c = clasificarMovimiento(m);
          if (!c) continue;
          const f = m.slatt_fecha ? new Date(m.slatt_fecha) : new Date(caja.register_opendate);
          if (f < r.reales.inicio || f >= r.reales.fin) continue;
          const titulo = { gasto: "Gasto", retiro: "Retiro", ingreso: "Ingreso" }[c.tipo];
          agregar(partesLocales(f, zona), c.tipo === "ingreso" ? "entro" : "salio", c.monto, "Efectivo", titulo + (c.detalle ? ": " + c.detalle : "") + " · " + nombre, {
            usuario: m.slatt_usuario || "",
            sin_hora: !m.slatt_fecha,
          });
        }
        const rc = caja.slatt_retiro_cierre;
        if (rc && num(rc.monto) > 0) {
          const f = new Date(rc.fecha);
          if (f >= r.reales.inicio && f < r.reales.fin)
            agregar(partesLocales(f, zona), "salio", num(rc.monto), "Efectivo", "Retiro al cerrar · " + nombre, { usuario: rc.usuario || "" });
        }
      }
      movs.sort((a, b) => (a.clave < b.clave ? 1 : a.clave > b.clave ? -1 : 0));

      const tot = (origen, sentido) => r2(movs.filter((m) => m.origen === origen && m.sentido === sentido).reduce((s, m) => s + m.monto, 0));
      ok(res, {
        desde: r.desde,
        hasta: r.hasta,
        movimientos: movs,
        totales: {
          efectivo: { entro: tot("efectivo", "entro"), salio: tot("efectivo", "salio") },
          banco: { entro: tot("banco", "entro"), salio: tot("banco", "salio") },
          vale: { entro: tot("vale", "entro"), salio: tot("vale", "salio") },
          sin_medio: { entro: tot("sin medio", "entro"), salio: tot("sin medio", "salio") },
        },
      });
    } catch (e) {
      falla(res, e, "dinero");
    }
  });

  /* ------------------------------------------------------------------ cajas */
  /* Número correlativo de cada caja (1, 2, 3…), por orden de apertura. */
  async function numerar(req) {
    const base = await db();
    const col = base.collection("cashregister");
    const sin = await col
      .find({ ...delComercio(req), slatt_numero: { $exists: false } }, { projection: { _id: 1, license: 1 } })
      .sort({ register_opendate: 1, _id: 1 })
      .toArray();
    if (!sin.length) return;
    const contadores = base.collection("slatt_contadores");
    for (const c of sin) {
      const clave = "cajas:" + String(c.license || "");
      const r = await contadores.findOneAndUpdate({ _id: clave }, { $inc: { n: 1 } }, { upsert: true, returnDocument: "after" });
      const doc = r && r.n != null ? r : r && r.value;
      await col.updateOne({ _id: c._id, slatt_numero: { $exists: false } }, { $set: { slatt_numero: doc.n } });
    }
  }

  /* Las cajas del local (Caja 1, Caja dueña…) que no están abiertas ahora. */
  async function paraAbrir(req) {
    const base = await db();
    const sucursales = await base.collection("branches").find({ ...delComercio(req) }, { projection: { register: 1, name: 1 } }).toArray();
    const abiertas = await base
      .collection("cashregister")
      .find({ ...delComercio(req), register_status: { $in: ABIERTA } }, { projection: { register_id: 1 } })
      .toArray();
    const ocupadas = new Set(abiertas.map((c) => String(c.register_id)));
    const lista = [];
    for (const b of sucursales)
      for (const r of b.register || [])
        if (r && r.register_id && !ocupadas.has(String(r.register_id))) lista.push({ register_id: String(r.register_id), register_name: r.register_name || "Caja" });
    return lista;
  }

  /* Lista de cajas. Todos la ven; la plata y el detalle, solo los jefes. */
  router.get("/cajas", async (req, res) => {
    try {
      const esJefe = jefe(req);
      const u = req.user || {};
      await numerar(req);
      const r = rango(req.query, zona);
      const cajas = await cajasEntre(req, r.reales);
      ok(res, {
        jefe: esJefe,
        desde: r.desde,
        hasta: r.hasta,
        para_abrir: await paraAbrir(req),
        cajas: cajas.map((c) => {
          const x = reporte.resumenCaja(c);
          const abierta = x.estado === "Abierta";
          const comun = {
            id: String(c._id),
            numero: c.slatt_numero || null,
            caja: x.caja,
            estado: x.estado,
            abierta,
            mia: abierta && (!c.current_user_id || String(c.current_user_id) === String(u._id)),
            usuario: x.usuario,
            abrio: c.register_opendate ? corta(partesLocales(c.register_opendate, zona)) : "",
            cerro: x.cerro ? corta(partesLocales(x.cerro, zona)) : "",
            cantidad_ventas: (c.register_sales || []).filter((s) => !s.slatt_cobro).length,
          };
          if (!esJefe) return comun;
          return {
            ...comun,
            ...x,
            abrio: comun.abrio,
            cerro: comun.cerro,
            retiro_cierre: c.slatt_retiro_cierre ? r2(num(c.slatt_retiro_cierre.monto)) : 0,
            ventas: (c.register_sales || []).map((s) => ({
              numero: s.sale_no || "",
              monto: r2(num(s.register_amount)),
              medio: nombreMedio(s.register_paymentmode),
              cobro: !!s.slatt_cobro,
              agregada: !!s.slatt_agregada,
            })),
            movimientos: (c.cashInOutDetail || [])
              .map((m) => {
                const x = clasificarMovimiento(m);
                return x && { ...x, hora: m.slatt_fecha ? corta(partesLocales(m.slatt_fecha, zona)) : "", agregado: !!m.slatt_agregado, usuario: m.slatt_usuario || "" };
              })
              .filter(Boolean),
          };
        }),
      });
    } catch (e) {
      falla(res, e, "cajas");
    }
  });

  /* Eliminar una caja: solo jefes y solo si no tiene ventas. Queda una copia en
     slatt_cajas_borradas por si hay que recuperarla. */
  router.post("/cajas/:id/eliminar", soloJefes, async (req, res) => {
    try {
      const base = await db();
      const caja = await cajaDelComercio(req, req.params.id);
      const ventas = (caja.register_sales || []).length;
      const atadas = await base.collection("sales").countDocuments({ ...delComercio(req), cashregister_id: { $in: [String(caja._id), caja._id] }, ...ventaValida });
      if (ventas || atadas)
        return error(res, 409, "Esta caja tiene ventas: pasalas a otra caja (Modificar → Pasar a esta caja, en la otra) antes de eliminarla.");
      await base.collection("slatt_cajas_borradas").insertOne({ ...caja, slatt_borrada: { fecha: new Date(), usuario: (req.user && req.user.username) || "" } });
      await base.collection("cashregister").deleteOne({ _id: caja._id });
      ok(res, { borrada: true, estaba_abierta: ABIERTA.includes(caja.register_status), caja: caja.register_name || "Caja", numero: caja.slatt_numero || null });
    } catch (e) {
      falla(res, e, "eliminar");
    }
  });

  async function cajaDelComercio(req, id) {
    const _id = idDe(id);
    if (!_id) throw Object.assign(new Error("Caja inválida."), { status: 400 });
    const caja = await (await db()).collection("cashregister").findOne({ _id, ...delComercio(req) });
    if (!caja) throw Object.assign(new Error("No encontré esa caja."), { status: 404 });
    return caja;
  }
  const nota = (req, que) => ({ fecha: new Date(), usuario: (req.user && req.user.username) || "", que });

  router.post("/cajas/:id/movimiento", async (req, res) => {
    const tipo = String(req.body?.tipo || "").toLowerCase();
    const monto = montoDe(req.body?.monto);
    const detalle = String(req.body?.detalle || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!["gasto", "retiro", "ingreso"].includes(tipo)) return error(res, 400, "¿Es un gasto, un retiro o un ingreso?");
    if (!(monto > 0)) return error(res, 400, "Poné el monto.");
    if (tipo === "gasto" && !detalle) return error(res, 400, "Escribí en qué se gastó.");
    try {
      const col = (await db()).collection("cashregister");
      const caja = await cajaDelComercio(req, req.params.id);
      // Los que no son jefes solo pueden anotar un gasto en una caja abierta.
      if (!jefe(req) && (tipo !== "gasto" || !ABIERTA.includes(caja.register_status)))
        return error(res, 403, "Eso es solo para los jefes. Vos podés anotar un gasto en la caja abierta.");
      const titulo = { gasto: "Gasto", retiro: "Retiro", ingreso: "Ingreso" }[tipo];
      const mov = {
        cashin_amount: tipo === "ingreso" ? monto : 0,
        cashout_amount: tipo === "ingreso" ? 0 : monto,
        cashin_description: tipo === "ingreso" ? titulo + ": " + (detalle || "sin detalle") : "",
        cashout_description: tipo === "ingreso" ? "" : titulo + ": " + (detalle || "sin detalle"),
        slatt_fecha: new Date(),
        slatt_usuario: (req.user && req.user.username) || "",
        slatt_agregado: true,
      };
      const despues = { ...caja, cashInOutDetail: [...(caja.cashInOutDetail || []), mov] };
      await col.updateOne(
        { _id: caja._id },
        {
          $push: { cashInOutDetail: mov, slatt_cambios: nota(req, `${titulo} agregado: ${monto}`) },
          $set: recalculoCierre(despues),
        },
      );
      ok(res, { caja: caja.register_name || "Caja", ...reporte.resumenCaja({ ...despues, ...recalculoCierre(despues) }) });
    } catch (e) {
      falla(res, e, "movimiento");
    }
  });

  /* Cambiar con cuánta plata arrancó una caja (abierta o cerrada). */
  router.post("/cajas/:id/apertura", soloJefes, async (req, res) => {
    const monto = montoDe(req.body?.monto);
    if (!(monto >= 0) || String(req.body?.monto ?? "").trim() === "") return error(res, 400, "Poné con cuánto arrancó la caja.");
    try {
      const col = (await db()).collection("cashregister");
      const caja = await cajaDelComercio(req, req.params.id);
      const antes = r2(num(caja.opening_float));
      const despues = { ...caja, opening_float: monto };
      await col.updateOne(
        { _id: caja._id },
        {
          $set: { opening_float: monto, ...recalculoCierre(despues) },
          $push: { slatt_cambios: nota(req, `Apertura: ${antes} -> ${monto}`) },
        },
      );
      ok(res, { caja: caja.register_name || "Caja", ...reporte.resumenCaja({ ...despues, ...recalculoCierre(despues) }) });
    } catch (e) {
      falla(res, e, "apertura");
    }
  });

  router.post("/cajas/:id/venta", soloJefes, async (req, res) => {
    const numero = String(req.body?.numero || "").trim().toUpperCase();
    if (!numero) return error(res, 400, "Poné el número de la venta.");
    try {
      const base = await db();
      const col = base.collection("cashregister");
      const destino = await cajaDelComercio(req, req.params.id);
      // El número completo (S-XXXX-000012) o solo el final (12).
      const filtro = /^\d+$/.test(numero)
        ? { sales_id: { $regex: "-0*" + numero + "$" } }
        : { sales_id: numero };
      const encontradas = await base.collection("sales").find({ ...delComercio(req), ...ventaValida, ...filtro }).limit(2).toArray();
      if (!encontradas.length) return error(res, 404, "No encontré la venta " + numero + ".");
      if (encontradas.length > 1) return error(res, 409, "Hay más de una venta que termina en " + numero + ": poné el número completo.");
      const v = encontradas[0];
      if (String(v.cashregister_id || "") === String(destino._id))
        return error(res, 409, "La venta " + v.sales_id + " ya está en esa caja.");

      // Sale de la caja donde quedó (si está en alguna) y entra en la elegida.
      const origen = await col.findOne({ ...delComercio(req), "register_sales.sales_id": v._id });
      let entradas = [];
      if (origen) {
        entradas = (origen.register_sales || []).filter((s) => String(s.sales_id) === String(v._id) && !s.slatt_cobro);
        const quedan = (origen.register_sales || []).filter((s) => !entradas.includes(s));
        const o2 = { ...origen, register_sales: quedan };
        await col.updateOne(
          { _id: origen._id },
          {
            $set: { register_sales: quedan, ...recalculoCierre(o2) },
            $push: { slatt_cambios: nota(req, `Venta ${v.sales_id} pasada a ${destino.register_name || "otra caja"}`) },
          },
        );
      }
      if (!entradas.length) {
        const pagos = reporte.cobrosDeVenta(v);
        entradas = [
          {
            sales_id: v._id,
            sale_no: v.sales_id || "",
            date: v.date,
            register_amount: r2(pagos.reduce((s, [, m]) => s + num(m), 0)),
            register_discount: num(v.discount),
            register_tax: num(v.tax),
            registerItems_return_total: 0,
            register_paymentmode: v.payment_mode || "",
            multi_payment: v.multi_payment || {},
          },
        ];
      }
      entradas = entradas.map((s) => ({ ...s, slatt_agregada: true }));
      const d2 = { ...destino, register_sales: [...(destino.register_sales || []), ...entradas] };
      await col.updateOne(
        { _id: destino._id },
        {
          $set: { register_sales: d2.register_sales, ...recalculoCierre(d2) },
          $push: { slatt_cambios: nota(req, `Venta ${v.sales_id} agregada`) },
        },
      );
      // La venta pasa a ser de ese día: queda con la hora de cierre de esa caja (o de
      // apertura, si sigue abierta), escrita como Posnic escribe la fecha de las ventas.
      const real = new Date(destino.register_closedate || destino.register_opendate);
      const [d, h] = partesLocales(real.getTime() - 60000, zona).split(" ");
      const [a, m, dia] = d.split("-").map(Number);
      const [hh, mm] = h.split(":").map(Number);
      await base.collection("sales").updateOne(
        { _id: v._id },
        {
          $set: { cashregister_id: String(destino._id), date: new Date(a, m - 1, dia, hh, mm), slatt_fecha_original: v.slatt_fecha_original || v.date },
        },
      );
      ok(res, { numero: v.sales_id, caja: destino.register_name || "Caja", ...reporte.resumenCaja({ ...d2, ...recalculoCierre(d2) }) });
    } catch (e) {
      falla(res, e, "venta");
    }
  });

  /* ------------------------------------------- abrir la siguiente al cerrar */
  router.post("/siguiente", async (req, res) => {
    const retiro = montoDe(req.body?.retiro || 0);
    if (retiro < 0) return error(res, 400, "Retiro inválido.");
    if (retiro > 0 && !jefe(req)) return error(res, 403, "Los retiros al cerrar los hacen los jefes.");
    try {
      const col = (await db()).collection("cashregister");
      const cerrada = await cajaDelComercio(req, req.body?.cerrada);
      if (String(cerrada.register_status || "").toLowerCase() !== "closed") return error(res, 409, "Esa caja todavía está abierta.");
      const base =
        cerrada.closing_counted != null ? num(cerrada.closing_counted) : cerrada.closing_expected != null ? num(cerrada.closing_expected) : esperadoDe(cerrada);
      if (req.body?.ver) return ok(res, { base: r2(base), contado: cerrada.closing_counted != null, caja: cerrada.register_name || "Caja" });
      if (retiro > base + 0.005) return error(res, 400, "No se puede retirar más de lo que hay en la caja.");
      const u = req.user || {};
      if (retiro > 0 && !(cerrada.slatt_retiro_cierre && num(cerrada.slatt_retiro_cierre.monto) > 0))
        await col.updateOne({ _id: cerrada._id }, { $set: { slatt_retiro_cierre: { monto: retiro, fecha: new Date(), usuario: u.username || "" } } });
      const apertura = r2(Math.max(0, base - retiro));

      // La caja nueva queda abierta pero libre: la toma el primero que la usa (el
      // mismo que cerró o el que entra después). Así no queda trabada a nombre de
      // quien cerró si se va.
      let nueva = await col.findOne({ register_id: cerrada.register_id, branch_id: cerrada.branch_id, license: cerrada.license, register_status: "Opened" });
      if (!nueva) {
        const ahora = new Date();
        const doc = {
          register_name: cerrada.register_name,
          register_id: cerrada.register_id,
          date: ahora,
          branch_id: cerrada.branch_id,
          branch_name: cerrada.branch_name || "",
          opening_float: apertura,
          register_status: "Opened",
          register_opendate: ahora,
          register_closedate: "",
          register_sales: [],
          payment_note: "",
          countedAmount: [],
          // Sin dueño: la toma el primero que vende o la elige (registerAdd).
          current_user: "",
          current_user_id: null,
          license: cerrada.license,
          slatt_abierta_sola: { desde: cerrada._id, fecha: ahora, usuario: u.username || "" },
        };
        try {
          const ins = await col.insertOne(doc);
          nueva = { ...doc, _id: ins.insertedId };
        } catch (e) {
          if (e && e.code === 11000) nueva = await col.findOne({ register_id: cerrada.register_id, branch_id: cerrada.branch_id, license: cerrada.license, register_status: "Opened" });
          else throw e;
        }
      }
      ok(res, {
        id: String(nueva._id),
        register_id: String(nueva.register_id),
        register_name: nueva.register_name,
        apertura: r2(num(nueva.opening_float)),
        retiro,
      });
    } catch (e) {
      falla(res, e, "siguiente");
    }
  });

  return router;
};

module.exports._interno = { montoDe, origenDe, estadoDe, pagosAlVender, partesVenta, partesLocales, corta, medioPosnic, nombreMedio };
