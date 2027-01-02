"use strict";
/*
 * Módulo PROVEEDORES (API).  Rutas bajo /api/slatt/proveedores  (solo jefes: hay costos)
 *
 * Cuánto se le debe a cada proveedor. Se cargan sus facturas (o remitos) con los
 * artículos, la cantidad y el costo de ese día: la deuda queda fija a ese costo aunque
 * después cambien los precios, y los artículos se suman al stock del ABM.
 *
 *   GET  /                         proveedores con lo que se les debe
 *   POST /                         { nombre, telefono }  nuevo proveedor
 *   GET  /articulos                artículos del ABM para elegir en la factura
 *   GET  /:id                      un proveedor: deuda, lo ya vendido, facturas y pagos
 *   POST /:id/factura { numero, fecha, ya_en_stock, lineas: [{ id | nuevo, cantidad, costo }] }
 *                                  nuevo = { nombre, categoria, precio } (se crea el artículo)
 *   POST /:id/pago    { monto, medio, fecha, detalle, de_la_caja }
 *   POST /:id/borrar  { factura | pago }   deshace también el stock o la salida de caja
 *
 * Lo ya vendido no se anota aparte: de lo facturado, lo que ya no está en el stock. Lo
 * que queda en stock se toma de las facturas más nuevas (se vende primero lo más viejo).
 * Así cuenta bien también una factura vieja, las devoluciones y los ajustes de stock.
 *
 * "ya_en_stock": para facturas viejas cuyos artículos ya estaban cargados. Suma la deuda
 * pero no toca el stock ni el costo del ABM.
 *
 * Colecciones propias: slatt_proveedores, slatt_proveedor_facturas, slatt_proveedor_pagos.
 * local.json -> "proveedores": nombres que se crean solos la primera vez.
 */
const reporte = require("../reporte_dia/api.js")._interno;
const cv = require("../caja_ventas/api.js")._interno;

const ABIERTA = ["Opened", "opened", "Open", "open"];
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const limpio = (s, max) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, max);
const igualQue = (s) => ({ $regex: "^" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", $options: "i" });
const mal = (status, texto) => Object.assign(new Error(texto), { status });

/* Cuántas unidades de cada línea ya se vendieron. Devuelve Map "factura|línea" -> unidades.
   `stock`: Map id de artículo -> unidades que hay hoy. */
function repartirVendidas(facturas, stock) {
  const quedan = new Map(stock);
  const vendidas = new Map();
  const nuevasPrimero = [...facturas].sort(
    (a, b) => new Date(b.fecha) - new Date(a.fecha) || String(b._id).localeCompare(String(a._id)),
  );
  for (const f of nuevasPrimero)
    (f.lineas || []).forEach((l, i) => {
      const id = String(l.item_id);
      const hay = Math.max(0, num(quedan.get(id)));
      const enStock = Math.min(l.cantidad, hay);
      quedan.set(id, hay - enStock);
      vendidas.set(String(f._id) + "|" + i, r2(l.cantidad - enStock));
    });
  return vendidas;
}

module.exports = function proveedores({ express, protect, BaseModel, ObjectId, StockLogsRepository, ItemService, local }) {
  const router = express.Router();
  const zona = local.zona_horaria || process.env.DEFAULT_TIMEZONE || "America/Argentina/Buenos_Aires";
  const ok = (res, data) => res.json({ type: "success", message: "", data });
  const error = (res, status, message) => res.status(status).json({ type: "error", message, data: null });
  const ruta = (que, fn) => async (req, res) => {
    try {
      ok(res, await fn(req));
    } catch (e) {
      if (e && e.status) return error(res, e.status, e.message);
      console.error("[slatt] proveedores/" + que + ":", e);
      error(res, 500, "No se pudo: " + (e && e.message));
    }
  };
  router.use(protect);
  router.use((req, res, next) =>
    reporte.esJefe(req.user, reporte.listaJefes(local)) ? next() : error(res, 403, "Proveedores es solo para los jefes."),
  );

  const col = async (n) => (await BaseModel.getDb()).collection(n);
  const idDe = (s) => (ObjectId.isValid(String(s || "")) ? new ObjectId(String(s)) : null);
  const usuario = (req) => (req.user && req.user.username) || "";
  const hoy = () => cv.partesLocales(new Date(), zona).slice(0, 10);

  function licencia(req) {
    const lic = (req.user && req.user.license) || BaseModel.license;
    return idDe(lic) || lic || null;
  }
  function delComercio(req) {
    const lic = licencia(req);
    return lic ? { license: { $in: [lic, String(lic)] } } : {};
  }
  function sucursal(req) {
    const b = req.tenantContext?.branchId || (Array.isArray(req.user?.branch_access) && req.user.branch_access[0]?.branch_id);
    return b ? String(b) : null;
  }
  function filtroArticulos(req) {
    const f = { ...delComercio(req), del_status: { $nin: [1, "1", true] } };
    const b = idDe(sucursal(req));
    if (b) f.branch_id = { $in: [b, String(b)] };
    return f;
  }

  /* Hoy: la hora de ahora. Otro día: el mediodía de ese día. */
  function fechaDe(texto) {
    const t = String(texto || "").trim();
    if (!t || t === hoy()) return new Date();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || isNaN(Date.parse(t))) throw mal(400, "Fecha inválida.");
    if (t > hoy()) throw mal(400, "La fecha no puede ser después de hoy.");
    return new Date(reporte.rangoDelDia(t, zona).inicio.getTime() + 12 * 3600000);
  }
  async function proveedorDe(req) {
    const _id = idDe(req.params.id);
    const p = _id && (await (await col("slatt_proveedores")).findOne({ _id, ...delComercio(req) }));
    if (!p) throw mal(404, "No encontré ese proveedor.");
    return p;
  }

  /* Facturas y pagos del comercio, con lo vendido de cada línea ya calculado. */
  async function cuentas(req) {
    const facturas = await (await col("slatt_proveedor_facturas")).find(delComercio(req)).sort({ fecha: -1, _id: -1 }).toArray();
    const pagos = await (await col("slatt_proveedor_pagos")).find(delComercio(req)).sort({ fecha: -1, _id: -1 }).toArray();
    const ids = [...new Set(facturas.flatMap((f) => f.lineas.map((l) => String(l.item_id))))].map((s) => new ObjectId(s));
    const items = await (await col("items"))
      .find({ _id: { $in: ids }, ...filtroArticulos(req) }, { projection: { available_quantity: 1 } })
      .toArray();
    const vendidas = repartirVendidas(facturas, new Map(items.map((i) => [String(i._id), num(i.available_quantity)])));
    for (const f of facturas) {
      f.lineas.forEach((l, i) => (l.vendidas = vendidas.get(String(f._id) + "|" + i)));
      f.vendido = r2(f.lineas.reduce((t, l) => t + l.vendidas * l.costo, 0));
    }
    return { facturas, pagos };
  }
  function resumen(p, { facturas, pagos }) {
    const suyas = facturas.filter((f) => String(f.proveedor_id) === String(p._id));
    const suyos = pagos.filter((x) => String(x.proveedor_id) === String(p._id));
    const facturado = r2(suyas.reduce((t, f) => t + f.total, 0));
    const vendido = r2(suyas.reduce((t, f) => t + f.vendido, 0));
    const pagado = r2(suyos.reduce((t, x) => t + x.monto, 0));
    return {
      id: String(p._id),
      nombre: p.nombre,
      telefono: p.telefono || "",
      facturado,
      pagado,
      vendido,
      en_stock: r2(facturado - vendido),
      deuda: r2(facturado - pagado),
      toca_pagar: r2(Math.max(0, vendido - pagado)),
      suyas,
      suyos,
    };
  }

  /* ------------------------------------------------------------- lista */
  async function sembrar(req) {
    const c = await col("slatt_proveedores");
    for (const nombre of local.proveedores || [])
      await c.updateOne(
        { license: licencia(req), nombre },
        { $setOnInsert: { telefono: "", creado: new Date(), creado_por: "local.json" } },
        { upsert: true },
      );
  }
  router.get("/", ruta("lista", async (req) => {
    const c = await col("slatt_proveedores");
    let lista = await c.find(delComercio(req)).toArray();
    if (!lista.length && (local.proveedores || []).length) {
      await sembrar(req);
      lista = await c.find(delComercio(req)).toArray();
    }
    const datos = await cuentas(req);
    const filas = lista
      .map((p) => {
        const { suyas, suyos, ...r } = resumen(p, datos);
        return r;
      })
      .sort((a, b) => b.deuda - a.deuda || a.nombre.localeCompare(b.nombre));
    return { proveedores: filas, total: r2(filas.reduce((t, p) => t + Math.max(0, p.deuda), 0)) };
  }));

  router.post("/", ruta("nuevo", async (req) => {
    const nombre = limpio(req.body?.nombre, 80);
    if (!nombre) throw mal(400, "Poné el nombre.");
    const c = await col("slatt_proveedores");
    if (await c.findOne({ ...delComercio(req), nombre: igualQue(nombre) })) throw mal(409, "Ya hay un proveedor con ese nombre.");
    const r = await c.insertOne({ nombre, telefono: limpio(req.body?.telefono, 30), creado: new Date(), creado_por: usuario(req), license: licencia(req) });
    return { id: String(r.insertedId) };
  }));

  router.get("/articulos", ruta("articulos", async (req) => {
    const items = await (await col("items"))
      .find(filtroArticulos(req), { projection: { itemid: 1, name: 1, company_price: 1, available_quantity: 1 } })
      .sort({ name: 1 })
      .toArray();
    return {
      articulos: items.map((i) => ({ id: String(i._id), codigo: i.itemid || "", nombre: i.name || "", costo: num(i.company_price), stock: num(i.available_quantity) })),
    };
  }));

  /* ------------------------------------------------------ un proveedor */
  router.get("/:id", ruta("proveedor", async (req) => {
    const p = await proveedorDe(req);
    const { suyas, suyos, ...r } = resumen(p, await cuentas(req));
    const dia = (f) => cv.partesLocales(f, zona).slice(0, 10);
    return {
      ...r,
      facturas: suyas.map((f) => ({
        id: String(f._id),
        numero: f.numero,
        dia: dia(f.fecha),
        total: f.total,
        vendido: f.vendido,
        ya_en_stock: !!f.ya_en_stock,
        usuario: f.usuario || "",
        lineas: f.lineas.map((l) => ({ codigo: l.codigo, nombre: l.nombre, cantidad: l.cantidad, costo: l.costo, vendidas: l.vendidas })),
      })),
      pagos: suyos.map((x) => ({ id: String(x._id), dia: dia(x.fecha), monto: x.monto, medio: x.medio, detalle: x.detalle || "", caja: x.caja || "", usuario: x.usuario || "" })),
    };
  }));

  /* ----------------------------------------------------------- stock */
  /* Suma (o resta) unidades a un artículo y lo deja anotado en Movimientos de stock. */
  async function moverStock(req, itemId, cantidad, set, nota, numero) {
    const filtro = { _id: itemId, ...filtroArticulos(req) };
    if (cantidad < 0) filtro.available_quantity = { $gte: -cantidad };
    const r = await (await col("items")).findOneAndUpdate(
      filtro,
      { $inc: { available_quantity: cantidad }, $set: { ...set, updated_date: new Date(), updated_by: usuario(req), updated_by_id: req.user?._id || null } },
      { returnDocument: "before" },
    );
    const it = r && r.value !== undefined ? r.value : r; // según la versión del driver
    if (!it) return false;
    const antes = num(it.available_quantity);
    const b = idDe(sucursal(req));
    const rama = b && (await (await col("branches")).findOne({ _id: b }, { projection: { stock_management_log: 1 } }));
    await new StockLogsRepository()
      .createStockLog({
        stocklog: rama?.stock_management_log !== false,
        branch_id: it.branch_id,
        view_item_id: it._id,
        item_barcode_id: it.barcode_id,
        item_name: it.name,
        item_quantity: String(antes + cantidad),
        process: "Factura proveedor",
        reference: numero,
        note: nota,
        date: new Date(),
        action: "Add",
        opening_balance: String(antes),
        closing_balance: String(antes + cantidad),
        count: String(cantidad),
        changed_by_userid: req.user?._id,
        changed_by: usuario(req),
      })
      .catch((e) => console.error("[slatt] proveedores: movimiento de stock", e.message));
    return true;
  }

  /* Artículos nuevos: los crea el importador de Posnic, sin stock (lo suma la factura). */
  async function crearArticulos(req, nuevos) {
    if (!nuevos.length) return;
    const u = req.user || {};
    const r = await new ItemService().importItems(
      nuevos.map((n, i) => ({
        name: n.nombre,
        itemid: "",
        category_name: n.categoria,
        discount_amount: 0,
        discount_percentage: 0,
        tax: 0,
        tax_type: "inclusive",
        mrp_price: n.precio,
        company_price: n.costo,
        selling_price: n.precio,
        available_quantity: 0,
        unit: "qty",
        sort_order: i + 1,
      })),
      { branchId: sucursal(req), licenseId: String(licencia(req)), user: u, branchName: "", userName: usuario(req), userId: u._id || null },
    );
    if (!r || r.status !== true || r.message === "CSV") throw mal(400, "No se pudo crear el artículo nuevo: " + ((r && r.message) || "error"));
  }

  /* --------------------------------------------------------- factura */
  router.post("/:id/factura", ruta("factura", async (req) => {
    const p = await proveedorDe(req);
    const numero = limpio(req.body?.numero, 40);
    if (!numero) throw mal(400, "Poné el número de la factura o remito.");
    const fecha = fechaDe(req.body?.fecha);
    const yaEnStock = req.body?.ya_en_stock === true;
    const pedidas = Array.isArray(req.body?.lineas) ? req.body.lineas.slice(0, 300) : [];
    if (!pedidas.length) throw mal(400, "Agregá al menos un artículo.");
    const facturas = await col("slatt_proveedor_facturas");
    if (await facturas.findOne({ ...delComercio(req), proveedor_id: p._id, numero: igualQue(numero) }))
      throw mal(409, "La factura " + numero + " ya está cargada.");

    // Primero se revisa todo; recién después se crea o cambia algo.
    const items = await col("items");
    const lineas = [];
    const vistos = new Set();
    for (const [i, l] of pedidas.entries()) {
      const donde = "Renglón " + (i + 1) + ": ";
      const cantidad = Number(l?.cantidad);
      const costo = cv.montoDe(l?.costo);
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100000) throw mal(400, donde + "la cantidad tiene que ser un número entero.");
      if (!(costo > 0) || costo > 1e9) throw mal(400, donde + "poné el costo por unidad.");
      let it = null;
      let nuevo = null;
      if (l.nuevo) {
        nuevo = { nombre: limpio(l.nuevo.nombre, 120), categoria: limpio(l.nuevo.categoria, 80) || "Otro", precio: cv.montoDe(l.nuevo.precio), costo };
        if (!nuevo.nombre) throw mal(400, donde + "poné el nombre del artículo nuevo.");
        if (!(nuevo.precio > 0) || nuevo.precio > 1e9) throw mal(400, donde + "poné el precio de venta del artículo nuevo.");
        if (await items.findOne({ ...filtroArticulos(req), name: igualQue(nuevo.nombre) }))
          throw mal(409, donde + nuevo.nombre + " ya existe en el ABM: elegilo de la lista.");
      } else {
        const _id = idDe(l?.id);
        it = _id && (await items.findOne({ _id, ...filtroArticulos(req) }));
        if (!it) throw mal(400, donde + "elegí el artículo de la lista.");
      }
      const clave = it ? String(it._id) : nuevo.nombre.toLowerCase();
      if (vistos.has(clave)) throw mal(400, donde + (it ? it.name : nuevo.nombre) + " está repetido: juntalo en un renglón.");
      vistos.add(clave);
      lineas.push({ it, nuevo, cantidad, costo });
    }

    await crearArticulos(req, lineas.filter((l) => l.nuevo).map((l) => l.nuevo));
    for (const l of lineas)
      if (l.nuevo) {
        l.it = await items.findOne({ ...filtroArticulos(req), name: igualQue(l.nuevo.nombre) });
        if (!l.it) throw new Error("no quedó creado " + l.nuevo.nombre);
      }

    const doc = {
      proveedor_id: p._id,
      numero,
      fecha,
      ya_en_stock: yaEnStock,
      lineas: lineas.map((l) => ({ item_id: l.it._id, codigo: l.it.itemid || "", nombre: l.it.name, cantidad: l.cantidad, costo: l.costo, sumada: false })),
      total: r2(lineas.reduce((t, l) => t + l.cantidad * l.costo, 0)),
      usuario: usuario(req),
      creada: new Date(),
      license: licencia(req),
    };
    const { insertedId } = await facturas.insertOne(doc);
    if (!yaEnStock)
      for (const [i, l] of doc.lineas.entries()) {
        // El costo del ABM es el de la factura más nueva que tenga ese artículo.
        const masNueva = await facturas.findOne({ ...delComercio(req), _id: { $ne: insertedId }, "lineas.item_id": l.item_id, fecha: { $gt: fecha } });
        const sumada = await moverStock(req, l.item_id, l.cantidad, masNueva ? {} : { company_price: l.costo }, "Factura " + numero + " de " + p.nombre, numero);
        if (!sumada) throw new Error("no se pudo sumar al stock " + l.nombre + ". Borrá la factura y cargala de nuevo");
        await facturas.updateOne(
          { _id: insertedId },
          { $set: { [`lineas.${i}.sumada`]: true, [`lineas.${i}.costo_antes`]: masNueva ? null : num(lineas[i].it.company_price) } },
        );
      }
    return { total: doc.total, unidades: doc.lineas.reduce((t, l) => t + l.cantidad, 0) };
  }));

  /* ------------------------------------------------------------ pago */
  router.post("/:id/pago", ruta("pago", async (req) => {
    const p = await proveedorDe(req);
    const monto = cv.montoDe(req.body?.monto);
    const medio = limpio(req.body?.medio, 40);
    if (!(monto > 0)) throw mal(400, "Poné cuánto le pagaste.");
    if (!medio) throw mal(400, "Elegí cómo le pagaste.");
    const fecha = fechaDe(req.body?.fecha);
    const _id = new ObjectId();
    let caja = null;
    if (req.body?.de_la_caja === true) {
      if (cv.origenDe(medio) !== "efectivo") throw mal(400, "De la caja solo puede salir efectivo.");
      if (cv.partesLocales(fecha, zona).slice(0, 10) !== hoy()) throw mal(400, "Un pago de otro día no puede salir de la caja de hoy.");
      const cajas = await col("cashregister");
      const abiertas = await cajas.find({ ...delComercio(req), register_status: { $in: ABIERTA } }).sort({ register_opendate: -1 }).toArray();
      caja = abiertas.find((x) => String(x.current_user_id) === String(req.user._id)) || abiertas.find((x) => !x.current_user_id) || (abiertas.length === 1 ? abiertas[0] : null);
      if (!caja) throw mal(409, "No encontré una caja abierta: abrí la caja, o destildá que salió de la caja.");
      const r = await cajas.updateOne(
        { _id: caja._id, register_status: { $in: ABIERTA } },
        {
          $push: {
            cashInOutDetail: {
              cashin_amount: 0,
              cashout_amount: monto,
              cashin_description: "",
              cashout_description: "Gasto: Pago a proveedor " + p.nombre,
              slatt_fecha: fecha,
              slatt_usuario: usuario(req),
              slatt_agregado: true,
              slatt_proveedor_pago: _id,
            },
          },
        },
      );
      if (!r.modifiedCount) throw mal(409, "La caja se acaba de cerrar. Probá de nuevo.");
    }
    await (await col("slatt_proveedor_pagos")).insertOne({
      _id,
      proveedor_id: p._id,
      monto,
      medio,
      fecha,
      detalle: limpio(req.body?.detalle, 120),
      caja_id: caja && caja._id,
      caja: caja ? caja.register_name || "Caja" : "",
      usuario: usuario(req),
      license: licencia(req),
    });
    return { monto, caja: caja ? caja.register_name || "Caja" : "" };
  }));

  /* ---------------------------------------------------------- borrar */
  router.post("/:id/borrar", ruta("borrar", async (req) => {
    const p = await proveedorDe(req);
    if (req.body?.pago) {
      const pagos = await col("slatt_proveedor_pagos");
      const x = await pagos.findOne({ _id: idDe(req.body.pago), proveedor_id: p._id });
      if (!x) throw mal(404, "No encontré ese pago.");
      if (x.caja_id) {
        const cajas = await col("cashregister");
        const r = await cajas.updateOne(
          { _id: x.caja_id, register_status: { $in: ABIERTA } },
          { $pull: { cashInOutDetail: { slatt_proveedor_pago: x._id } } },
        );
        if (!r.matchedCount && (await cajas.findOne({ _id: x.caja_id })))
          throw mal(409, "Ese pago salió de una caja que ya se cerró: no se puede borrar.");
      }
      await pagos.deleteOne({ _id: x._id });
      return { borrado: true };
    }
    const facturas = await col("slatt_proveedor_facturas");
    const f = await facturas.findOne({ _id: idDe(req.body?.factura), proveedor_id: p._id });
    if (!f) throw mal(404, "No encontré esa factura.");
    const items = await col("items");
    const sumadas = f.lineas.map((l, i) => ({ ...l, i })).filter((l) => l.sumada);
    for (const l of sumadas) {
      const it = await items.findOne({ _id: l.item_id, ...filtroArticulos(req) });
      if (it && num(it.available_quantity) < l.cantidad)
        throw mal(409, "No se puede borrar: de " + l.nombre + " quedan " + num(it.available_quantity) + " en stock y la factura sumó " + l.cantidad + ".");
      l.it = it;
    }
    for (const l of sumadas) {
      if (!l.it) continue; // el artículo ya no existe
      const volver = l.costo_antes > 0 && num(l.it.company_price) === l.costo ? { company_price: l.costo_antes } : {};
      if (!(await moverStock(req, l.item_id, -l.cantidad, volver, "Se borró la factura " + f.numero + " de " + p.nombre, f.numero)))
        throw mal(409, "El stock de " + l.nombre + " cambió recién. Probá de nuevo.");
      await facturas.updateOne({ _id: f._id }, { $set: { [`lineas.${l.i}.sumada`]: false } });
    }
    await facturas.deleteOne({ _id: f._id });
    return { borrado: true };
  }));

  return router;
};

// Para las pruebas.
module.exports._interno = { repartirVendidas };
