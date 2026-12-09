"use strict";
/*
 * Módulo REPORTE DEL DÍA (API).  Rutas bajo /api/slatt/reporte_dia
 *
 * Un resumen simple de un día para los jefes:
 *   - ventas del día (cantidad, total, por vendedor, lo que quedó a cuenta corriente)
 *   - cobros por medio de pago (Efectivo, Débito, MercadoPago...)
 *   - cajas del día: con cuánto abrió, cuánto efectivo tendría que haber,
 *     cuánto contaron y la diferencia
 *
 *   GET /api/slatt/reporte_dia/acceso              { jefe: true/false }  cualquier usuario con sesión
 *   GET /api/slatt/reporte_dia?fecha=AAAA-MM-DD    el reporte (solo jefes; sin fecha: hoy)
 *
 * Quién es jefe: el administrador del comercio y los usuarios de la lista "jefes"
 * (base.json para todos los comercios + local.json de cada uno; o la variable
 * SLATT_JEFES, separada por comas, que reemplaza a las listas). Se compara el
 * nombre de usuario sin importar mayúsculas. El que no es jefe recibe 403.
 *
 * Solo lee: no cambia nada de la base. Slatt no factura: esto es control interno.
 */
const fs = require("fs");
const path = require("path");

// Ventas que cuentan (mismo criterio que los reportes de Posnic: sin ventas en
// espera ni canceladas). Las devoluciones se informan aparte.
const PROCESOS_VENTA = ["Add", "Edit", "PartialReturn", "FullReturn"];
// Nombres de Posnic -> como los ve el local (slatt/aplicar.js -> PAGOS_POSNIC al revés).
const NOMBRES_PAGO = { cash: "Efectivo", card: "Tarjeta" };

function listaJefes(local) {
  const env = (process.env.SLATT_JEFES || "").trim();
  if (env) return env.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  let base = {};
  try {
    base = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", "..", "base.json"), "utf8"),
    );
  } catch (e) {
    /* sin base.json */
  }
  return [...(base.jefes || []), ...(local.jefes || [])]
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);
}

function esAdmin(u) {
  return ["super_admin", "admin"].includes(
    String((u && (u.usertype || u.role)) || "").toLowerCase(),
  );
}

function esJefe(u, jefes) {
  if (!u) return false;
  if (esAdmin(u)) return true;
  const nombre = String(u.username || "").trim().toLowerCase();
  return !!nombre && jefes.includes(nombre);
}

/* Minutos que la zona horaria está corrida de UTC en ese momento (Argentina: -180). */
function desfase(fecha, zona) {
  const p = {};
  new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
    .formatToParts(fecha)
    .forEach((x) => (p[x.type] = x.value));
  const comoUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((comoUtc - fecha.getTime()) / 60000);
}

/* "AAAA-MM-DD" de hoy en la zona del local. */
function hoy(zona) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/* Desde las 00:00 hasta las 24:00 de ese día en la zona del local, en UTC. */
function rangoDelDia(fecha, zona) {
  const [a, m, d] = fecha.split("-").map(Number);
  const medianocheUtc = Date.UTC(a, m - 1, d);
  const inicio = new Date(
    medianocheUtc - desfase(new Date(medianocheUtc), zona) * 60000,
  );
  const finUtc = Date.UTC(a, m - 1, d + 1);
  const fin = new Date(finUtc - desfase(new Date(finUtc), zona) * 60000);
  return { inicio, fin };
}

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n) => Math.round(n * 100) / 100;

function nombrePago(modo) {
  const t = String(modo || "").trim();
  if (!t) return "Sin medio de pago";
  return NOMBRES_PAGO[t.toLowerCase()] || t;
}

/* Lo cobrado en una venta, repartido por medio de pago. Una venta pagada en
   partes trae multi_payment ({ Efectivo: 100, Débito: 50 } o una lista). */
function cobrosDeVenta(v) {
  let mp = v.multi_payment;
  if (typeof mp === "string") {
    try {
      mp = JSON.parse(mp);
    } catch (e) {
      mp = null;
    }
  }
  const partes = [];
  if (Array.isArray(mp) && mp.length) {
    for (const e of mp) {
      if (!e) continue;
      partes.push([
        e.payment_mode || e.mode || e.name || e.method || e.type || "",
        num(e.amount != null ? e.amount : e.value),
      ]);
    }
  } else if (mp && typeof mp === "object" && Object.keys(mp).length) {
    for (const [k, val] of Object.entries(mp)) partes.push([k, num(val)]);
  }
  if (partes.length) return partes.filter(([, monto]) => monto);

  if (v.payment_status === "Unpaid") return [];
  const total = num(v.sales_total != null ? v.sales_total : v.total);
  // Pago parcial: lo que pagó en el momento (el resto queda a cuenta corriente).
  const pagado =
    String(v.partial_check) === "true" ? Math.min(num(v.partial_balance), total) : total;
  return pagado ? [[v.payment_mode, pagado]] : [];
}

/* Efectivo que tendría que haber en la caja: lo mismo que calcula Posnic al cerrar
   (api/src/repositories/register.repository.js -> _expectedCashAtClose). */
function efectivoEsperado(caja) {
  let ventas = 0;
  for (const s of caja.register_sales || []) {
    let mp = s.multi_payment;
    if (typeof mp === "string") {
      try {
        mp = JSON.parse(mp);
      } catch (e) {
        mp = {};
      }
    }
    if (mp && typeof mp === "object" && !Array.isArray(mp) && Object.keys(mp).length) {
      for (const [k, val] of Object.entries(mp))
        if (String(k).toLowerCase() === "cash") ventas += num(val);
    } else if (String(s.register_paymentmode || "").toLowerCase() === "cash") {
      ventas += num(s.register_amount);
    }
  }
  let entra = 0;
  let sale = 0;
  for (const m of caja.cashInOutDetail || []) {
    entra += num(m.cashin_amount);
    sale += num(m.cashout_amount);
  }
  return {
    apertura: r2(num(caja.opening_float)),
    ventas_efectivo: r2(ventas),
    ingresos: r2(entra),
    retiros: r2(sale),
    esperado: r2(num(caja.opening_float) + ventas + entra - sale),
  };
}

function resumenCaja(caja) {
  const cuentas = efectivoEsperado(caja);
  const cerrada = String(caja.register_status || "").toLowerCase() === "closed";
  const contadoEntrada = (caja.countedAmount || []).find(
    (c) => String(c.paymenttype || "").toLowerCase() === "cash",
  );
  let esperado = cuentas.esperado;
  let contado = contadoEntrada ? r2(num(contadoEntrada.value)) : null;
  let diferencia = contado === null ? null : r2(contado - esperado);
  // Caja cerrada: los números que quedaron guardados al cerrar no cambian después.
  if (cerrada && caja.closing_expected != null) {
    esperado = r2(num(caja.closing_expected));
    contado = caja.closing_counted == null ? null : r2(num(caja.closing_counted));
    diferencia = caja.over_short == null ? null : r2(num(caja.over_short));
  }
  return {
    caja: caja.register_name || "Caja",
    usuario: caja.current_user || "",
    estado: cerrada ? "Cerrada" : "Abierta",
    abrio: caja.register_opendate || null,
    cerro: cerrada ? caja.register_closedate || null : null,
    ...cuentas,
    esperado,
    contado,
    diferencia,
  };
}

module.exports = function reporteDia({ express, protect, BaseModel, ObjectId, local }) {
  const router = express.Router();
  router.use(protect);

  const zona = local.zona_horaria || process.env.DEFAULT_TIMEZONE || "America/Argentina/Buenos_Aires";
  const ok = (res, data) => res.json({ type: "success", message: "", data });
  const error = (res, status, message) =>
    res.status(status).json({ type: "error", message, data: null });

  router.get("/acceso", (req, res) => ok(res, { jefe: esJefe(req.user, listaJefes(local)) }));

  router.get("/", async (req, res) => {
    if (!esJefe(req.user, listaJefes(local)))
      return error(res, 403, "El reporte del día es solo para los jefes.");
    const fecha = String(req.query.fecha || "").trim() || hoy(zona);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(Date.parse(fecha)))
      return error(res, 400, "Fecha inválida.");
    const { inicio, fin } = rangoDelDia(fecha, zona);

    try {
      const db = await BaseModel.getDb();
      // Solo lo de este comercio. La licencia puede estar guardada como ObjectId o texto.
      const delComercio = {};
      const lic = (req.user && req.user.license) || BaseModel.license;
      if (lic) {
        const variantes = [lic, String(lic)];
        if (ObjectId.isValid(String(lic))) variantes.push(new ObjectId(String(lic)));
        delComercio.license = { $in: variantes };
      }

      const ventas = await db
        .collection("sales")
        .find(
          {
            ...delComercio,
            date: { $gte: inicio, $lt: fin },
            sale_process: { $in: PROCESOS_VENTA },
            payment_status: { $ne: "Cancelled" },
            deleted: { $ne: true },
            is_deleted: { $ne: true },
          },
          {
            projection: {
              sales_id: 1,
              sale_process: 1,
              sales_total: 1,
              total: 1,
              items_total: 1,
              items_return_total: 1,
              payment_status: 1,
              payment_pending: 1,
              payment_mode: 1,
              multi_payment: 1,
              partial_check: 1,
              partial_balance: 1,
              user_name: 1,
              created_by: 1,
              customer_name: 1,
              date: 1,
            },
          },
        )
        .toArray();

      let total = 0;
      let aCuenta = 0;
      let devoluciones = 0;
      const porPago = new Map();
      const porVendedor = new Map();
      for (const v of ventas) {
        const monto = num(v.sales_total != null ? v.sales_total : v.total);
        total += monto;
        aCuenta += num(v.payment_pending);
        devoluciones += num(v.items_return_total);
        for (const [modo, cobrado] of cobrosDeVenta(v)) {
          const n = nombrePago(modo);
          porPago.set(n, (porPago.get(n) || 0) + cobrado);
        }
        const quien = v.user_name || v.created_by || "Sin nombre";
        const fila = porVendedor.get(quien) || { vendedor: quien, ventas: 0, total: 0 };
        fila.ventas += 1;
        fila.total += monto;
        porVendedor.set(quien, fila);
      }
      const cobros = [...porPago.entries()]
        .map(([medio, monto]) => ({ medio, monto: r2(monto) }))
        .sort((a, b) => b.monto - a.monto);

      // Cajas que se usaron ese día: abiertas ese día, cerradas ese día o que
      // siguen abiertas desde antes.
      const cajas = await db
        .collection("cashregister")
        .find({
          ...delComercio,
          register_opendate: { $lt: fin },
          $or: [
            { register_opendate: { $gte: inicio } },
            { register_closedate: { $gte: inicio, $lt: fin } },
            { register_status: { $nin: ["closed", "Closed"] } },
          ],
        })
        .sort({ register_opendate: 1 })
        .toArray();
      const resumenCajas = cajas.map(resumenCaja);
      const conDiferencia = resumenCajas.filter((c) => c.diferencia !== null);

      ok(res, {
        fecha,
        comercio: local.nombre_corto || local.nombre || local.id,
        ventas: {
          cantidad: ventas.length,
          total: r2(total),
          promedio: ventas.length ? r2(total / ventas.length) : 0,
          a_cuenta_corriente: r2(aCuenta),
          devoluciones: r2(devoluciones),
          por_vendedor: [...porVendedor.values()]
            .map((f) => ({ ...f, total: r2(f.total) }))
            .sort((a, b) => b.total - a.total),
        },
        cobros,
        total_cobrado: r2(cobros.reduce((s, c) => s + c.monto, 0)),
        cajas: resumenCajas,
        diferencia_caja: conDiferencia.length
          ? r2(conDiferencia.reduce((s, c) => s + c.diferencia, 0))
          : null,
      });
    } catch (e) {
      console.error("[slatt] reporte del día:", e);
      error(res, 500, "No pude armar el reporte: " + e.message);
    }
  });

  return router;
};

// Para las pruebas.
module.exports._interno = { esJefe, listaJefes, rangoDelDia, cobrosDeVenta, resumenCaja };
