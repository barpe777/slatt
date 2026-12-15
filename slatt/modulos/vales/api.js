"use strict";
/*
 * Módulo VALES (API).  Rutas bajo /api/slatt/vales
 *
 * Cambios con vale: la clienta trae una prenda (otro talle, otro color, otro modelo),
 * la prenda vuelve al stock y se le da un vale por el monto. Después compra lo que
 * quiera y paga con la forma de pago "Vale" (y la diferencia con otra forma).
 *
 *   GET  /?q=                       vales (número, clienta, saldo)
 *   GET  /uno?numero=               un vale
 *   POST /                          { clienta, telefono, motivo, monto?, devueltas: [{ id, cantidad }] }
 *                                   devuelve las prendas al stock y crea el vale
 *   POST /usar  { numero, venta }   descuenta del vale lo que la venta pagó con "Vale"
 *   POST /anular { numero }         solo la dueña
 *
 * Colección slatt_vales. El número sale de slatt_estado { _id: "vales:<local>" }.
 * Slatt no factura: el vale es un comprobante interno del local.
 */
const reporte = require("../reporte_dia/api.js")._interno;

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v == null ? "" : v).replace(/[$\s]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};
const limpiar = (s, max = 80) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);

module.exports = function vales({ express, protect, BaseModel, ObjectId, StockLogsRepository, local }) {
  const router = express.Router();
  router.use(protect);
  const ok = (res, data, message = "") => res.json({ type: "success", message, data });
  const error = (res, status, message) => res.status(status).json({ type: "error", message, data: null });
  const esAdmin = (u) => ["super_admin", "admin"].includes(String((u && u.usertype) || "").toLowerCase());
  const db = () => BaseModel.getDb();
  const col = async () => (await db()).collection("slatt_vales");

  const sucursal = (req) => {
    const b = req.tenantContext?.branchId || (Array.isArray(req.user?.branch_access) && req.user.branch_access[0]?.branch_id);
    return b ? String(b) : null;
  };
  const filtroSucursal = (req) => {
    const b = sucursal(req);
    return b && ObjectId.isValid(b) ? { branch_id: { $in: [new ObjectId(b), b] } } : {};
  };

  function publico(v) {
    return {
      numero: v.numero,
      fecha: v.fecha,
      clienta: v.clienta || "",
      telefono: v.telefono || "",
      motivo: v.motivo || "",
      monto: v.monto,
      saldo: v.saldo,
      estado: v.estado,
      devueltas: v.devueltas || [],
      usos: v.usos || [],
      hecho_por: v.hecho_por || "",
    };
  }

  router.get("/", async (req, res) => {
    const q = limpiar(req.query.q, 40);
    const f = { local: local.id };
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      f.$or = [{ clienta: rx }, { telefono: rx }];
      if (/^\d+$/.test(q)) f.$or.push({ numero: Number(q) });
    }
    const lista = await (await col()).find(f).sort({ numero: -1 }).limit(200).toArray();
    ok(res, lista.map(publico));
  });

  router.get("/uno", async (req, res) => {
    const v = await (await col()).findOne({ local: local.id, numero: Number(req.query.numero) || -1 });
    if (!v) return error(res, 404, "No existe el vale " + limpiar(req.query.numero, 12) + ".");
    ok(res, publico(v));
  });

  router.post("/", async (req, res) => {
    const b = req.body || {};
    const devueltas = (Array.isArray(b.devueltas) ? b.devueltas : [])
      .filter((d) => d && ObjectId.isValid(String(d.id)))
      .slice(0, 30);
    try {
      const items = (await db()).collection("items");
      const u = req.user || {};
      const ahora = new Date();
      const lineas = [];
      let suma = 0;
      for (const d of devueltas) {
        const it = await items.findOne({ _id: new ObjectId(String(d.id)), ...filtroSucursal(req) });
        if (!it) return error(res, 404, "No encontré una de las prendas devueltas.");
        const cantidad = Math.max(1, Math.round(num(d.cantidad) || 1));
        lineas.push({ it, cantidad });
        suma += cantidad * num(it.selling_price);
      }
      const monto = b.monto !== undefined && b.monto !== "" ? r2(num(b.monto)) : r2(suma);
      if (!(monto > 0)) return error(res, 400, "Poné el monto del vale.");
      if (!lineas.length && !limpiar(b.motivo)) return error(res, 400, "Elegí la prenda que devuelve o escribí el motivo.");

      const estado = (await db()).collection("slatt_estado");
      const c = await estado.findOneAndUpdate(
        { _id: "vales:" + local.id },
        { $inc: { n: 1 } },
        { upsert: true, returnDocument: "after" },
      );
      const numero = (c && (c.value ? c.value.n : c.n)) || 1;

      // Las prendas vuelven al stock (queda en Movimientos de stock).
      const logs = new StockLogsRepository();
      for (const { it, cantidad } of lineas) {
        const antes = num(it.available_quantity);
        const despues = antes + cantidad;
        await items.updateOne({ _id: it._id }, { $set: { available_quantity: despues, updated_date: ahora } });
        if (it.track_inventory !== false)
          await logs
            .createStockLog({
              stocklog: true,
              branch_id: it.branch_id,
              view_item_id: it._id,
              item_barcode_id: it.barcode_id,
              item_name: it.name,
              item_quantity: String(despues),
              process: "Cambio",
              reference: "Vale " + numero,
              note: "Cambio con vale N° " + numero,
              date: ahora,
              action: "Add",
              opening_balance: String(antes),
              closing_balance: String(despues),
              count: String(cantidad),
              changed_by_userid: u._id,
              changed_by: u.username,
            })
            .catch((e) => console.error("[slatt] vales: movimiento de stock", e.message));
      }

      const vale = {
        local: local.id,
        branch_id: sucursal(req) && ObjectId.isValid(sucursal(req)) ? new ObjectId(sucursal(req)) : null,
        numero,
        fecha: ahora,
        clienta: limpiar(b.clienta, 60),
        telefono: limpiar(b.telefono, 30),
        motivo: limpiar(b.motivo, 80),
        monto,
        saldo: monto,
        estado: "Activo",
        devueltas: lineas.map(({ it, cantidad }) => ({ id: String(it._id), nombre: it.name, cantidad, precio: num(it.selling_price) })),
        usos: [],
        hecho_por: u.username || "",
      };
      await (await col()).insertOne(vale);
      ok(res, publico(vale), "Vale N° " + numero + " por $ " + monto);
    } catch (e) {
      console.error("[slatt] vales:", e);
      error(res, 500, "No pude hacer el vale: " + e.message);
    }
  });

  /* Después de guardar una venta: lo que se pagó con "Vale" se descuenta del vale. */
  router.post("/usar", async (req, res) => {
    const numero = Number(req.body?.numero);
    const ventaId = limpiar(req.body?.venta, 40);
    if (!numero || !ventaId) return error(res, 400, "Falta el vale o la venta.");
    try {
      const c = await col();
      const v = await c.findOne({ local: local.id, numero });
      if (!v) return error(res, 404, "No existe el vale " + numero + ".");
      if (v.estado === "Anulado") return error(res, 409, "El vale " + numero + " está anulado.");
      // Posnic contesta el guardado con el _id de la venta (a veces como sales_id).
      const quien = [{ sales_id: ventaId }, { sale_number: ventaId }];
      if (ObjectId.isValid(ventaId)) quien.push({ _id: new ObjectId(ventaId) });
      const venta = await (await db()).collection("sales").findOne({ $or: quien });
      if (!venta) return error(res, 404, "No encontré la venta " + ventaId + ".");
      const conVale = reporte
        .cobrosDeVenta(venta)
        .filter(([medio]) => /vale/i.test(String(medio)))
        .reduce((s, [, m]) => s + m, 0);
      const refVenta = venta.sale_number || venta.sales_id || String(venta._id);
      if ((v.usos || []).some((x) => x.venta === refVenta)) return ok(res, publico(v));
      if (!(conVale > 0)) return error(res, 400, "La venta " + refVenta + " no se pagó con la forma de pago Vale.");
      const usado = r2(Math.min(conVale, v.saldo));
      const saldo = r2(v.saldo - usado);
      await c.updateOne(
        { _id: v._id },
        {
          $set: { saldo, estado: saldo <= 0 ? "Usado" : "Activo" },
          $push: { usos: { venta: refVenta, monto: usado, fecha: new Date(), por: req.user?.username || "" } },
        },
      );
      const nuevo = await c.findOne({ _id: v._id });
      ok(res, { ...publico(nuevo), excedido: r2(conVale - usado) });
    } catch (e) {
      console.error("[slatt] vales/usar:", e);
      error(res, 500, "No pude descontar el vale: " + e.message);
    }
  });

  router.post("/anular", async (req, res) => {
    if (!esAdmin(req.user)) return error(res, 403, "Solo la dueña anula vales.");
    const numero = Number(req.body?.numero);
    const r = await (await col()).updateOne({ local: local.id, numero }, { $set: { estado: "Anulado", saldo: 0, anulado_por: req.user?.username || "" } });
    if (!r.matchedCount) return error(res, 404, "No existe el vale.");
    ok(res, { numero });
  });

  return router;
};
