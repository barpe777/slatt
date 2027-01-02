"use strict";
/*
 * Módulo DATOS DE LA VENTA (API).  Rutas bajo /api/slatt/datos_venta
 *
 * En el cobro, debajo de la forma de pago, se piden los datos del comprador:
 * factura A (CUIT, razón social, condición frente al IVA) o B (DNI, nombre y
 * apellido), más celular, mail, domicilio y el N° de serie de cada vehículo. Con eso:
 *   - el cliente queda guardado (o se usa el que ya tenía ese documento)
 *   - se hace una garantía por cada vehículo vendido (colección "garantias")
 *   - la venta aparece en "Para facturar", con los datos listos para copiar en ARCA
 *
 * Slatt NO emite la factura: guarda los datos y si ya se hizo o no.
 *
 *   GET  /config                 qué categorías son vehículos
 *   GET  /documento?doc=         cliente ya cargado con ese DNI o CUIT
 *   POST /cliente                { datos, cliente_id }  cliente para asociar a la venta
 *   POST /guardar                { venta_id, datos, series, se_lleva_despues, vendedor }
 *                                repetirlo no duplica nada
 *   GET  /lista?estado=pendiente|facturada     (jefes)
 *   POST /facturada              { venta_id, facturada, numero }   (jefes)
 *
 * En la venta de Posnic (colección "sales") queda slatt_factura: { tipo, condicion_iva,
 * documento_tipo, documento, nombre, apellido, razon_social, celular, email, domicilio,
 * estado: "pendiente" | "facturada", numero, ... }.
 *
 * local.json -> "datos_venta": { "vehiculos": [categorías que llevan garantía y datos
 * obligatorios] }.
 */
const reporte = require("../reporte_dia/api.js")._interno;
const clienteVenta = require("../cliente_venta/api.js");
const garantias = require("../garantias/api.js");

const PROCESOS_VENTA = ["Add", "Edit", "PartialReturn", "FullReturn"];
// Según ARCA un responsable inscripto hace A a otro inscripto y a un monotributista,
// y B a consumidor final y a exentos.
const CONDICIONES = {
  A: ["Responsable inscripto", "Monotributista"],
  B: ["Consumidor final", "IVA exento"],
};
const DOCUMENTOS = ["DNI", "CUIT", "Pasaporte"];

const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const texto = (v, max = 100) =>
  String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const digitos = (s) => String(s || "").replace(/\D/g, "");
const parejo = (s) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/* CUIT/CUIL: 11 números y el último es el verificador. */
function cuitValido(v) {
  const d = digitos(v);
  if (d.length !== 11) return false;
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((a, p, i) => a + p * Number(d[i]), 0);
  const resto = 11 - (suma % 11);
  return (resto === 11 ? 0 : resto === 10 ? 9 : resto) === Number(d[10]);
}

/* Limpia y valida lo que se cargó. Devuelve { datos } o { error }. */
function validarDatos(b) {
  b = b || {};
  const tipo = b.tipo === "A" ? "A" : "B";
  const documento_tipo = tipo === "A" ? "CUIT" : DOCUMENTOS.includes(b.documento_tipo) ? b.documento_tipo : "DNI";
  const documento =
    documento_tipo === "Pasaporte"
      ? texto(b.documento, 20).toUpperCase().replace(/[^A-Z0-9]/g, "")
      : digitos(b.documento);
  const datos = {
    tipo,
    documento_tipo,
    documento,
    condicion_iva: CONDICIONES[tipo].includes(b.condicion_iva) ? b.condicion_iva : tipo === "A" ? "" : CONDICIONES.B[0],
    razon_social: tipo === "A" ? texto(b.razon_social, 120) : "",
    nombre: tipo === "B" ? texto(b.nombre, 60) : "",
    apellido: tipo === "B" ? texto(b.apellido, 60) : "",
    celular: texto(b.celular, 30),
    email: texto(b.email, 100),
    domicilio: texto(b.domicilio, 150),
  };
  if (documento_tipo === "CUIT" && !cuitValido(documento))
    return { error: "El CUIT no es válido: revisá los 11 números." };
  if (documento_tipo === "DNI" && !/^\d{7,8}$/.test(documento))
    return { error: "El DNI tiene que tener 7 u 8 números." };
  if (documento_tipo === "Pasaporte" && documento.length < 5)
    return { error: "Completá el número de pasaporte." };
  if (tipo === "A" && !datos.razon_social) return { error: "Completá la razón social." };
  if (tipo === "A" && !datos.condicion_iva)
    return { error: "Elegí si es responsable inscripto o monotributista." };
  if (tipo === "B" && (!datos.nombre || !datos.apellido))
    return { error: "Completá el nombre y el apellido." };
  if (datos.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email))
    return { error: "El mail no es válido." };
  return { datos };
}

const nombreCompleto = (d) => (d.tipo === "A" ? d.razon_social : `${d.nombre} ${d.apellido}`.trim());

module.exports = function datosVenta({ express, protect, BaseModel, ObjectId, local }) {
  const router = express.Router();
  router.use(protect);
  const cfg = local.datos_venta || {};
  const vehiculos = (cfg.vehiculos || []).map(parejo);
  const esVehiculo = (categoria) => vehiculos.includes(parejo(categoria));

  const ok = (res, data, message = "") => res.json({ type: "success", message, data });
  const error = (res, status, message) => res.status(status).json({ type: "error", message, data: null });
  const falla = (res, e, que) => {
    console.error("[slatt] datos_venta/" + que + ":", e);
    return error(res, 500, "No se pudo: " + (e && e.message));
  };
  const db = () => BaseModel.getDb();
  const oid = (v) => (v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null);
  const usuario = (req) => (req.user && req.user.username) || "";
  const esAdmin = (req) => ["super_admin", "admin"].includes((req.user || {}).usertype);
  const permiso = (req, sobre) => {
    if (esAdmin(req)) return true;
    const a = ((req.user && req.user.access) || {})[sobre] || {};
    return a.write === true;
  };
  const soloJefes = (req, res, next) =>
    reporte.esJefe(req.user, reporte.listaJefes(local)) ? next() : error(res, 403, "Esto es solo para los jefes.");
  function delComercio(req) {
    const lic = (req.user && req.user.license) || BaseModel.license;
    if (!lic) return {};
    const v = [lic, String(lic)];
    if (ObjectId.isValid(String(lic))) v.push(new ObjectId(String(lic)));
    return { license: { $in: v } };
  }

  /* El cliente que tiene ese documento (se guarda con o sin puntos y guiones). */
  async function clientePorDocumento(documento) {
    const limpio = String(documento || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (limpio.length < 5) return null;
    return (await db()).collection("customers").findOne({
      documento: new RegExp("^\\W*" + limpio.split("").join("\\W*") + "\\W*$", "i"),
      del_status: { $nin: [1, "1", true] },
    });
  }

  /* Posnic no deja repetir un mail entre clientes (ni uno borrado). Si ya lo tiene otro
     (una pareja, el mail del local), el cliente se guarda sin mail: no puede frenar la
     venta, y el mail queda igual en la venta y en la garantía. */
  async function mailLibre(col, email, propio) {
    if (!email) return "";
    const otro = await col.findOne({
      email: new RegExp("^" + email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"),
      ...(propio ? { _id: { $ne: propio } } : {}),
    });
    return otro ? "" : email;
  }

  router.get("/config", (req, res) => ok(res, { vehiculos: cfg.vehiculos || [], condiciones: CONDICIONES }));

  router.get("/documento", async (req, res) => {
    const c = ((req.user || {}).access || {}).customer || {};
    if (!esAdmin(req) && c.read !== true && c.write !== true)
      return error(res, 403, "No tenés permiso para ver clientes.");
    try {
      const encontrado = await clientePorDocumento(texto(req.query.doc, 20));
      ok(res, encontrado ? clienteVenta.paraPantalla(encontrado) : null);
    } catch (e) {
      falla(res, e, "documento");
    }
  });

  /* Antes de guardar la venta: el cliente al que va. Mismo documento = mismo cliente.
     Si no hay, y el elegido arriba no tenía documento, se le completa; si no, se crea. */
  router.post("/cliente", async (req, res) => {
    if (!permiso(req, "customer")) return error(res, 403, "No tenés permiso para cargar clientes.");
    const { datos, error: msg } = validarDatos((req.body || {}).datos);
    if (msg) return error(res, 400, msg);
    try {
      const col = (await db()).collection("customers");
      let c = await clientePorDocumento(datos.documento);
      if (!c) {
        const elegido = oid((req.body || {}).cliente_id);
        const previo = elegido && (await col.findOne({ _id: elegido, del_status: { $nin: [1, "1", true] } }));
        if (
          previo &&
          !/walk-?in/i.test(previo.name || "") &&
          !String(previo.documento || "").trim() &&
          parejo(previo.name) === parejo(nombreCompleto(datos))
        )
          c = previo;
      }
      const ahora = new Date();
      if (c) {
        // Solo se completa lo que falta: no se pisa lo que ya estaba cargado.
        const falta = {};
        const completar = (campo, valor) => {
          if (valor && !String(c[campo] || "").trim()) falta[campo] = valor;
        };
        completar("documento", datos.documento);
        completar("phone", datos.celular);
        completar("email", await mailLibre(col, datos.email, c._id));
        completar("address", datos.domicilio);
        if (c.tipo_consumidor !== datos.condicion_iva) falta.tipo_consumidor = datos.condicion_iva;
        if (Object.keys(falta).length) {
          await col.updateOne({ _id: c._id }, { $set: { ...falta, updated_date: ahora, updated_by: usuario(req) } });
          c = { ...c, ...falta };
        }
        return ok(res, clienteVenta.paraPantalla(c));
      }
      const doc = await clienteVenta.nuevoCliente(col, ObjectId, req.user, {
        name: nombreCompleto(datos),
        nombre: datos.nombre,
        apellido: datos.apellido,
        razon_social: datos.razon_social,
        documento: datos.documento,
        tipo_consumidor: datos.condicion_iva,
        email: await mailLibre(col, datos.email),
        phone: datos.celular,
        address: datos.domicilio,
      });
      ok(res, clienteVenta.paraPantalla(doc), "Cliente creado.");
    } catch (e) {
      falla(res, e, "cliente");
    }
  });

  /* Después de guardar la venta: anota los datos en ella y hace las garantías. */
  router.post("/guardar", async (req, res) => {
    if (!permiso(req, "sales")) return error(res, 403, "No tenés permiso para vender.");
    const b = req.body || {};
    const id = oid(b.venta_id);
    if (!id) return error(res, 400, "Falta la venta.");
    const { datos, error: msg } = validarDatos(b.datos);
    if (msg) return error(res, 400, msg);
    try {
      const base = await db();
      const ventas = base.collection("sales");
      const venta = await ventas.findOne({ _id: id, ...delComercio(req) });
      if (!venta) return error(res, 404, "No encontré esa venta.");
      // Ya guardada (reintento): valen los primeros datos.
      await ventas.updateOne(
        { _id: id, slatt_factura: { $exists: false } },
        { $set: { slatt_factura: { ...datos, estado: "pendiente", numero: "", cargado: new Date(), cargado_por: usuario(req) } } },
      );
      const hechas = await garantias.desdeVenta({
        base,
        ObjectId,
        local,
        req,
        venta,
        comprador: datos,
        esVehiculo,
        series: Array.isArray(b.series) ? b.series : [],
        vendedor: texto(b.vendedor, 60),
        // Lo anotado en la venta manda: en un reintento pueden habérselo llevado ya.
        sinEntregar: venta.slatt_entrega
          ? venta.slatt_entrega.estado !== "entregado"
          : b.se_lleva_despues === true || num(venta.payment_pending) > 0.005,
      });
      ok(res, { garantias: hechas });
    } catch (e) {
      falla(res, e, "guardar");
    }
  });

  /* ------------------------------------------------------- para facturar */
  router.get("/lista", soloJefes, async (req, res) => {
    const estado = req.query.estado === "facturada" ? "facturada" : "pendiente";
    try {
      const base = await db();
      const ventas = await base
        .collection("sales")
        .find(
          {
            ...delComercio(req),
            "slatt_factura.estado": estado,
            sale_process: { $in: PROCESOS_VENTA },
            payment_status: { $ne: "Cancelled" },
            deleted: { $ne: true },
            is_deleted: { $ne: true },
          },
          { projection: { wording_snapshot: 0, changes: 0 } },
        )
        .sort(estado === "facturada" ? { "slatt_factura.facturada_el": -1 } : { date: -1 })
        .limit(500)
        .toArray();
      const garantiasDe = {};
      const filas = await base
        .collection("garantias")
        .find({ venta_id: { $in: ventas.map((v) => v._id) }, del_status: { $ne: 1 } })
        .project({ numero: 1, numero_serie: 1, venta_id: 1, producto: 1 })
        .sort({ numero: 1 })
        .toArray();
      for (const g of filas)
        (garantiasDe[String(g.venta_id)] = garantiasDe[String(g.venta_id)] || []).push({
          id: String(g._id),
          numero: g.numero,
          serie: g.numero_serie || "",
          producto: (g.producto && g.producto.nombre) || "",
        });
      ok(
        res,
        ventas.map((v) => ({
          id: String(v._id),
          numero: v.sales_id || "",
          // Posnic guarda la fecha de la venta ya en la hora del local.
          fecha: fechaVenta(v.date),
          total: r2(num(v.sales_total != null ? v.sales_total : v.total)),
          debe: r2(num(v.payment_pending)),
          devuelto: r2(num(v.items_return_total)),
          articulos: (v.items || []).map((it) => {
            const cantidad = num(it.item_quantity) || 1;
            return {
              nombre: texto(it.item_name, 150),
              cantidad,
              total: r2(num(it.total_amount != null ? it.total_amount : num(it.item_price) * cantidad)),
            };
          }),
          factura: { ...v.slatt_factura, quien: nombreCompleto(v.slatt_factura) },
          garantias: garantiasDe[String(v._id)] || [],
        })),
      );
    } catch (e) {
      falla(res, e, "lista");
    }
  });

  router.post("/facturada", soloJefes, async (req, res) => {
    const b = req.body || {};
    const id = oid(b.venta_id);
    if (!id) return error(res, 400, "Falta la venta.");
    const hecha = b.facturada === true;
    try {
      const r = await (await db()).collection("sales").updateOne(
        { _id: id, ...delComercio(req), slatt_factura: { $exists: true } },
        {
          $set: {
            "slatt_factura.estado": hecha ? "facturada" : "pendiente",
            "slatt_factura.numero": hecha ? texto(b.numero, 30) : "",
            "slatt_factura.facturada_el": hecha ? new Date() : null,
            "slatt_factura.facturada_por": hecha ? usuario(req) : "",
          },
        },
      );
      if (!r.matchedCount) return error(res, 404, "No encontré esa venta.");
      ok(res, null);
    } catch (e) {
      falla(res, e, "facturada");
    }
  });

  return router;
};

function fechaVenta(f) {
  const d = new Date(f);
  if (isNaN(d)) return "";
  const dos = (n) => String(n).padStart(2, "0");
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}`;
}

module.exports._interno = { validarDatos, cuitValido };
