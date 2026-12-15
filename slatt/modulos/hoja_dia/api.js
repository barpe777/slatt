"use strict";
/*
 * Módulo HOJA DEL DÍA (API).  Rutas bajo /api/slatt/hoja_dia
 *
 * La hoja amarilla con la que el local controlaba cada día, armada sola con las
 * ventas del sistema:
 *
 *   FECHA ...                                   CAJA ...
 *   EFECTIVO        | TARJETA        | TRANSFERENCIA      una fila por cobro
 *   VTA EFVO / VTA TARJETA / VTA TRANSF / TOTAL VENTAS
 *   EFVO - GTOS = SUBTOTAL - RETIRO = SALDO
 *
 * más el porcentaje de cada medio de pago ("con qué vendés más") y la vista del mes.
 *
 *   GET  /acceso                     { jefe }                       cualquiera con sesión
 *   GET  /?fecha=AAAA-MM-DD          la hoja de ese día              solo jefes
 *   GET  /mes?mes=AAAA-MM            un renglón por día + totales    solo jefes
 *   GET  /movimientos                gastos y retiros de hoy         jefes: todos; el resto: los suyos
 *   POST /movimiento { tipo: "gasto" | "retiro", monto, detalle }
 *        Anota un gasto (cualquiera) o un retiro (solo jefes) en la caja abierta, como
 *        un "retiro de efectivo" de Posnic: así el cierre de caja también lo descuenta.
 *        La descripción empieza con "Gasto:" o "Retiro:" para separarlos en la hoja.
 *
 * Solo jefes ven plata del día (el administrador y la lista "jefes"): la vendedora
 * vende, anota gastos y cierra la caja contando, sin ver lo que tendría que haber.
 * Slatt no factura: esto es control interno.
 */
const reporte = require("../reporte_dia/api.js")._interno;

const PROCESOS_VENTA = ["Add", "Edit", "PartialReturn", "FullReturn"];

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const normal = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/* Columnas de la hoja. Lo que no es ninguna de estas va a "Otros". */
const COLUMNAS = [
  { id: "efectivo", titulo: "Efectivo" },
  { id: "tarjeta", titulo: "Tarjeta" },
  { id: "transferencia", titulo: "Transferencia" },
  { id: "vale", titulo: "Vale" },
  { id: "otros", titulo: "Otros" },
];
function columnaDe(medio) {
  const m = normal(medio);
  if (m === "cash" || m.includes("efectivo")) return "efectivo";
  if (m === "card" || /tarjeta|debito|credito|posnet|visa|master/.test(m)) return "tarjeta";
  if (/transfer|mercado ?pago|^mp$|qr|cvu|alias/.test(m)) return "transferencia";
  if (/vale/.test(m)) return "vale";
  return "otros";
}
const NOMBRES = { cash: "Efectivo", card: "Tarjeta" };
const nombreMedio = (m) => NOMBRES[normal(m)] || String(m || "Sin medio");

function hoy(zona) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function diaLocal(fecha, zona) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(fecha);
}
/*
 * La fecha de una venta: Posnic guarda la hora que muestra la pantalla de la venta
 * (hora del local, "2026/12/15 02:12 AM") leída con la zona horaria del servidor.
 * En la PC del local (hora argentina) queda la hora real; en un servidor en UTC queda
 * la hora del local escrita como si fuera UTC. Para que el día salga bien en los dos
 * casos, el día de las ventas se arma igual: medianoche leída con la zona del servidor.
 */
const dos = (n) => String(n).padStart(2, "0");
function rangoVentas(fecha) {
  const [a, m, d] = fecha.split("-").map(Number);
  return { inicio: new Date(a, m - 1, d, 0, 0, 0), fin: new Date(a, m - 1, d + 1, 0, 0, 0) };
}
function diaVenta(fecha) {
  const d = new Date(fecha);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}
function horaVenta(fecha) {
  const d = new Date(fecha);
  return `${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
function horaLocal(fecha, zona) {
  return new Intl.DateTimeFormat("es-AR", { timeZone: zona, hour: "2-digit", minute: "2-digit", hour12: false }).format(fecha);
}

/* Un movimiento de caja de Posnic (cashInOutDetail) -> gasto, retiro o ingreso. */
function clasificar(m) {
  const sale = num(m.cashout_amount);
  const entra = num(m.cashin_amount);
  const texto = String(m.cashout_description || m.cashin_description || "").trim();
  if (sale) return { tipo: /^retiro/i.test(texto) ? "retiro" : "gasto", monto: sale, detalle: texto.replace(/^(gasto|retiro)\s*:\s*/i, "") };
  if (entra) return { tipo: "ingreso", monto: entra, detalle: texto };
  return null;
}

/* Lo que se vendió en una venta, corto: "320 Corpiño… T.90B · Negro". */
function detalleVenta(v) {
  return (v.items || [])
    .map((it) => {
      const q = num(it.item_quantity) || 1;
      return (q !== 1 ? q + "× " : "") + String(it.item_name || "").trim();
    })
    .filter(Boolean)
    .join(", ");
}

module.exports = function hojaDia({ express, protect, BaseModel, ObjectId, local }) {
  const router = express.Router();
  router.use(protect);
  const zona = local.zona_horaria || process.env.DEFAULT_TIMEZONE || "America/Argentina/Buenos_Aires";
  const ok = (res, data) => res.json({ type: "success", message: "", data });
  const error = (res, status, message) => res.status(status).json({ type: "error", message, data: null });
  const jefe = (req) => reporte.esJefe(req.user, reporte.listaJefes(local));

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

  async function ventasEntre(req, inicio, fin) {
    return (await BaseModel.getDb())
      .collection("sales")
      .find(
        {
          ...delComercio(req),
          date: { $gte: inicio, $lt: fin },
          sale_process: { $in: PROCESOS_VENTA },
          payment_status: { $ne: "Cancelled" },
          deleted: { $ne: true },
          is_deleted: { $ne: true },
        },
        {
          projection: {
            sales_id: 1,
            sales_total: 1,
            total: 1,
            items_return_total: 1,
            payment_status: 1,
            payment_pending: 1,
            payment_mode: 1,
            multi_payment: 1,
            partial_check: 1,
            partial_balance: 1,
            customer_name: 1,
            user_name: 1,
            date: 1,
            "items.item_name": 1,
            "items.item_quantity": 1,
            "items.item_id": 1,
            "items.category_name": 1,
            "items.total_amount": 1,
          },
        },
      )
      .sort({ date: 1 })
      .toArray();
  }

  async function cajasEntre(req, inicio, fin) {
    return (await BaseModel.getDb())
      .collection("cashregister")
      .find({
        ...delComercio(req),
        register_opendate: { $lt: fin },
        $or: [
          { register_opendate: { $gte: inicio } },
          { register_closedate: { $gte: inicio, $lt: fin } },
          { register_status: { $nin: ["closed", "Closed"] } },
        ],
      })
      .sort({ register_opendate: 1 })
      .toArray();
  }

  /* Gastos y retiros con fecha (los que anota Slatt la llevan; los de Posnic no,
     y se toman del día en que se abrió la caja). */
  function movimientosDe(cajas, inicio, fin) {
    const lista = [];
    for (const c of cajas) {
      for (const m of c.cashInOutDetail || []) {
        const x = clasificar(m);
        if (!x) continue;
        const cuando = m.slatt_fecha ? new Date(m.slatt_fecha) : c.register_opendate ? new Date(c.register_opendate) : null;
        if (cuando && (cuando < inicio || cuando >= fin)) continue;
        lista.push({ ...x, fecha: cuando, usuario: m.slatt_usuario || c.current_user || "", caja: c.register_name || "Caja" });
      }
    }
    return lista;
  }

  function armarHoja(ventas) {
    const columnas = {};
    for (const c of COLUMNAS) columnas[c.id] = { ...c, filas: [], total: 0 };
    let total = 0;
    let aCuenta = 0;
    let devoluciones = 0;
    const porMedio = new Map();
    for (const v of ventas) {
      const monto = num(v.sales_total != null ? v.sales_total : v.total);
      total += monto;
      aCuenta += num(v.payment_pending);
      devoluciones += num(v.items_return_total);
      for (const [modo, cobrado] of reporte.cobrosDeVenta(v)) {
        const col = columnas[columnaDe(modo)];
        col.filas.push({
          hora: v.date ? horaVenta(v.date) : "",
          detalle: detalleVenta(v),
          monto: r2(cobrado),
          venta: v.sales_id || "",
          medio: nombreMedio(modo),
          clienta: v.customer_name && !/walk-?in/i.test(v.customer_name) ? v.customer_name : "",
        });
        col.total += cobrado;
        const n = nombreMedio(modo);
        porMedio.set(n, (porMedio.get(n) || 0) + cobrado);
      }
    }
    const cobrado = Object.values(columnas).reduce((s, c) => s + c.total, 0);
    const lista = Object.values(columnas).map((c) => ({
      id: c.id,
      titulo: c.titulo,
      filas: c.filas,
      total: r2(c.total),
      porcentaje: cobrado ? Math.round((c.total / cobrado) * 1000) / 10 : 0,
    }));
    return {
      columnas: lista,
      medios: [...porMedio.entries()]
        .map(([medio, monto]) => ({ medio, monto: r2(monto), porcentaje: cobrado ? Math.round((monto / cobrado) * 1000) / 10 : 0 }))
        .sort((a, b) => b.monto - a.monto),
      ventas: ventas.length,
      total_ventas: r2(total),
      total_cobrado: r2(cobrado),
      a_cuenta: r2(aCuenta),
      devoluciones: r2(devoluciones),
    };
  }

  router.get("/acceso", (req, res) => ok(res, { jefe: jefe(req) }));

  router.get("/", async (req, res) => {
    if (!jefe(req)) return error(res, 403, "La hoja del día es solo para la dueña.");
    const fecha = String(req.query.fecha || "").trim() || hoy(zona);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(Date.parse(fecha))) return error(res, 400, "Fecha inválida.");
    const { inicio, fin } = reporte.rangoDelDia(fecha, zona);
    const rv = rangoVentas(fecha);
    try {
      const ventas = await ventasEntre(req, rv.inicio, rv.fin);
      const cajas = await cajasEntre(req, inicio, fin);
      const hoja = armarHoja(ventas);
      const movs = movimientosDe(cajas, inicio, fin);
      const suma = (t) => r2(movs.filter((m) => m.tipo === t).reduce((s, m) => s + m.monto, 0));
      const efvo = hoja.columnas.find((c) => c.id === "efectivo").total;
      const gastos = suma("gasto");
      const retiros = suma("retiro");
      const resumenes = cajas.map(reporte.resumenCaja);
      ok(res, {
        fecha,
        comercio: local.nombre_corto || local.nombre,
        cajas: resumenes.map((c) => c.caja).filter((x, i, a) => a.indexOf(x) === i),
        ...hoja,
        caja: {
          apertura: r2(resumenes.reduce((s, c) => s + num(c.apertura), 0)),
          efectivo: efvo,
          gastos,
          subtotal: r2(efvo - gastos),
          retiros,
          saldo: r2(efvo - gastos - retiros),
          ingresos: suma("ingreso"),
          contado: resumenes.some((c) => c.contado !== null) ? r2(resumenes.reduce((s, c) => s + num(c.contado), 0)) : null,
          diferencia: resumenes.some((c) => c.diferencia !== null) ? r2(resumenes.reduce((s, c) => s + num(c.diferencia), 0)) : null,
          estado: resumenes.length ? (resumenes.every((c) => c.estado === "Cerrada") ? "Cerrada" : "Abierta") : "Sin caja",
        },
        movimientos: movs.map((m) => ({ ...m, hora: m.fecha ? horaLocal(m.fecha, zona) : "" })),
      });
    } catch (e) {
      console.error("[slatt] hoja del día:", e);
      error(res, 500, "No pude armar la hoja: " + e.message);
    }
  });

  router.get("/mes", async (req, res) => {
    if (!jefe(req)) return error(res, 403, "El resumen del mes es solo para la dueña.");
    const mes = String(req.query.mes || "").trim() || hoy(zona).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mes)) return error(res, 400, "Mes inválido.");
    const [a, m] = mes.split("-").map(Number);
    const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const inicio = reporte.rangoDelDia(`${mes}-01`, zona).inicio;
    const fin = reporte.rangoDelDia(`${mes}-${String(ultimo).padStart(2, "0")}`, zona).fin;
    try {
      const ventas = await ventasEntre(req, rangoVentas(`${mes}-01`).inicio, rangoVentas(`${mes}-${dos(ultimo)}`).fin);
      const cajas = await cajasEntre(req, inicio, fin);
      const movs = movimientosDe(cajas, inicio, fin);
      const dias = new Map();
      for (const v of ventas) {
        const d = diaVenta(v.date);
        if (!dias.has(d)) dias.set(d, []);
        dias.get(d).push(v);
      }
      const filas = [];
      for (let d = 1; d <= ultimo; d++) {
        const f = `${mes}-${String(d).padStart(2, "0")}`;
        const vs = dias.get(f) || [];
        const movsDia = movs.filter((x) => x.fecha && diaLocal(x.fecha, zona) === f);
        if (!vs.length && !movsDia.length) continue;
        const h = armarHoja(vs);
        const fila = { fecha: f, ventas: h.ventas, total: h.total_ventas, cobrado: h.total_cobrado };
        for (const c of h.columnas) fila[c.id] = c.total;
        fila.gastos = r2(movsDia.filter((x) => x.tipo === "gasto").reduce((s, x) => s + x.monto, 0));
        fila.retiros = r2(movsDia.filter((x) => x.tipo === "retiro").reduce((s, x) => s + x.monto, 0));
        filas.push(fila);
      }
      const h = armarHoja(ventas);

      // Lo más vendido: por artículo (código) y por tipo.
      const porArticulo = new Map();
      const porTipo = new Map();
      const ids = new Set();
      for (const v of ventas) for (const it of v.items || []) if (it.item_id) ids.add(String(it.item_id));
      const db = await BaseModel.getDb();
      const items = await db
        .collection("items")
        .find({ _id: { $in: [...ids].filter((x) => ObjectId.isValid(x)).map((x) => new ObjectId(x)) } }, { projection: { slatt_articulo: 1, variant_parent_name: 1, name: 1 } })
        .toArray();
      const infoItem = new Map(items.map((i) => [String(i._id), i]));
      for (const v of ventas)
        for (const it of v.items || []) {
          const q = num(it.item_quantity) || 1;
          const i = infoItem.get(String(it.item_id)) || {};
          const clave = i.slatt_articulo || it.item_name || "Sin nombre";
          const nombre = i.variant_parent_name || it.item_name || clave;
          const x = porArticulo.get(clave) || { articulo: clave, nombre, cantidad: 0, total: 0 };
          x.cantidad += q;
          x.total += num(it.total_amount);
          porArticulo.set(clave, x);
          const t = it.category_name || "Otro";
          const y = porTipo.get(t) || { tipo: t, cantidad: 0, total: 0 };
          y.cantidad += q;
          y.total += num(it.total_amount);
          porTipo.set(t, y);
        }
      ok(res, {
        mes,
        dias: filas,
        columnas: h.columnas.map((c) => ({ id: c.id, titulo: c.titulo, total: c.total, porcentaje: c.porcentaje })),
        medios: h.medios,
        ventas: h.ventas,
        total_ventas: h.total_ventas,
        total_cobrado: h.total_cobrado,
        a_cuenta: h.a_cuenta,
        gastos: r2(movs.filter((x) => x.tipo === "gasto").reduce((s, x) => s + x.monto, 0)),
        retiros: r2(movs.filter((x) => x.tipo === "retiro").reduce((s, x) => s + x.monto, 0)),
        mas_vendidos: [...porArticulo.values()]
          .map((x) => ({ ...x, total: r2(x.total) }))
          .sort((a2, b) => b.cantidad - a2.cantidad || b.total - a2.total)
          .slice(0, 15),
        por_tipo: [...porTipo.values()].map((x) => ({ ...x, total: r2(x.total) })).sort((a2, b) => b.total - a2.total),
      });
    } catch (e) {
      console.error("[slatt] hoja del mes:", e);
      error(res, 500, "No pude armar el mes: " + e.message);
    }
  });

  router.get("/movimientos", async (req, res) => {
    const { inicio, fin } = reporte.rangoDelDia(hoy(zona), zona);
    try {
      const cajas = await cajasEntre(req, inicio, fin);
      let movs = movimientosDe(cajas, inicio, fin).filter((m) => m.tipo !== "ingreso");
      if (!jefe(req)) movs = movs.filter((m) => m.usuario === (req.user && req.user.username));
      ok(res, movs.map((m) => ({ ...m, hora: m.fecha ? horaLocal(m.fecha, zona) : "" })));
    } catch (e) {
      error(res, 500, e.message);
    }
  });

  router.post("/movimiento", async (req, res) => {
    const tipo = String(req.body?.tipo || "").toLowerCase();
    const monto = r2(num(String(req.body?.monto || "").replace(/\./g, "").replace(",", ".")));
    const detalle = String(req.body?.detalle || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!["gasto", "retiro"].includes(tipo)) return error(res, 400, "¿Es un gasto o un retiro?");
    if (tipo === "retiro" && !jefe(req)) return error(res, 403, "Los retiros los anota la dueña.");
    if (!(monto > 0)) return error(res, 400, "Poné el monto.");
    if (tipo === "gasto" && !detalle) return error(res, 400, "Escribí en qué se gastó.");
    try {
      const col = (await BaseModel.getDb()).collection("cashregister");
      const u = req.user || {};
      const abiertas = await col
        .find({ ...delComercio(req), register_status: { $in: ["Opened", "opened", "Open", "open"] } })
        .sort({ register_opendate: -1 })
        .toArray();
      const caja = abiertas.find((c) => String(c.current_user_id) === String(u._id)) || abiertas[0];
      if (!caja) return error(res, 409, "No hay ninguna caja abierta: abrí la caja primero.");
      const texto = (tipo === "retiro" ? "Retiro" : "Gasto") + ": " + (detalle || "sin detalle");
      await col.updateOne(
        { _id: caja._id },
        {
          $push: {
            cashInOutDetail: {
              cashin_amount: 0,
              cashout_amount: monto,
              cashin_description: "",
              cashout_description: texto,
              slatt_fecha: new Date(),
              slatt_usuario: u.username || "",
            },
          },
        },
      );
      ok(res, { tipo, monto, detalle, caja: caja.register_name || "Caja" });
    } catch (e) {
      console.error("[slatt] hoja_dia/movimiento:", e);
      error(res, 500, "No pude anotarlo: " + e.message);
    }
  });

  return router;
};

module.exports._interno = { columnaDe, clasificar, detalleVenta, rangoVentas, diaVenta };
