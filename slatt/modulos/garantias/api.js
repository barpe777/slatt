"use strict";
/*
 * Módulo GARANTÍAS (API).  Rutas bajo /api/slatt/garantias
 *
 * Copia del funcionamiento de la app de garantías de Honeywhale:
 *   - datos del comprador (se copian en la garantía, aunque no se guarde el cliente)
 *   - producto, N° de serie / cuadro, fecha de venta, fecha de entrega, vendedor
 *   - vence N meses (local.json -> garantias.meses) desde la entrega
 *     (si no hay fecha de entrega, desde la venta)
 *   - numeración propia correlativa por local (N° 1, 2, 3...)
 * Agregado en Slatt: se puede crear desde una venta (GET /desde-venta/:id).
 *
 * Colección MongoDB: "garantias".
 */

const ESTADOS = ["Activa", "En reclamo", "Anulada"];
const CAMPOS_CLIENTE = ["nombre", "apellido", "dni", "email", "celular"];

function texto(v, max = 100) {
  return String(v == null ? "" : v)
    .trim()
    .slice(0, max);
}
function fechaISO(v) {
  const s = texto(v, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : null;
}
function sumarMeses(iso, meses) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + meses;
  const anio = y + Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}
function hoyBA() {
  // Fecha de hoy en Buenos Aires (YYYY-MM-DD).
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());
}

function sucursal(req) {
  const b =
    req.tenantContext?.branchId ||
    (Array.isArray(req.user?.branch_access) &&
      req.user.branch_access[0]?.branch_id);
  return b ? String(b) : null;
}
async function proximoNumero(col, branch) {
  const ultima = await col.find({ branch_id: branch }).sort({ numero: -1 }).limit(1).toArray();
  return ((ultima[0] && ultima[0].numero) || 0) + 1;
}

/* Garantías de una venta recién guardada, sin pasar por el formulario: una por cada
   unidad vendida de un vehículo (las usa el módulo datos_venta). Cada una lleva
   venta_unidad ("<renglón>-<unidad>"): repetir el pedido no las duplica.
   series: [{ producto_id, series: ["...", ...] }]. Sin entregar, la fecha de entrega
   queda vacía hasta que se marca "Entregado" (ver marcarEntregadas). */
async function desdeVenta({ base, ObjectId, local, req, venta, comprador, esVehiculo, series, vendedor, sinEntregar }) {
  const col = base.collection("garantias");
  // Dos pedidos iguales a la vez (reintento): la base no deja repetir la unidad.
  await col.createIndex(
    { venta_id: 1, venta_unidad: 1 },
    { unique: true, partialFilterExpression: { venta_unidad: { $exists: true } }, name: "slatt_venta_unidad" },
  );
  const branch = sucursal(req);
  const oid = (v) => (v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null);
  const empresa = comprador.tipo === "A";
  const porProducto = {};
  for (const s of series || [])
    if (s && s.producto_id) porProducto[String(s.producto_id)] = [...(Array.isArray(s.series) ? s.series : [])];
  const hoy = hoyBA();
  const hechas = [];
  for (const [renglon, it] of (venta.items || []).entries()) {
    const producto_id = oid(it.item_id || it.id);
    const item = producto_id && (await base.collection("items").findOne({ _id: producto_id }));
    const categoria = it.category_name || (item && item.category_name) || "";
    if (!esVehiculo(categoria)) continue;
    const unidades = Math.min(Math.max(Math.round(Number(it.item_quantity) || 1), 1), 50);
    const suyas = porProducto[String(it.item_id || it.id)] || [];
    for (let u = 0; u < unidades; u++) {
      const numero_serie = texto(suyas.shift(), 60);
      const clave = { venta_id: venta._id, venta_unidad: `${renglon}-${u}` };
      let g = await col.findOne(clave);
      if (!g) {
        g = {
          ...clave,
          cliente_id: oid(venta.customer_id),
          cliente: {
            nombre: empresa ? comprador.razon_social : comprador.nombre,
            apellido: empresa ? "" : comprador.apellido,
            dni: comprador.documento,
            email: comprador.email,
            celular: comprador.celular,
            empresa,
          },
          producto_id,
          producto: { nombre: texto(it.item_name || (item && item.name), 150), categoria: texto(categoria, 60) },
          venta_numero: texto(venta.sales_id, 40),
          numero_serie,
          fecha_venta: hoy,
          fecha_entrega: sinEntregar ? null : hoy,
          vendedor: vendedor || texto(venta.user_name || venta.created_by, 60),
          notas: "",
          estado: "Activa",
          numero: await proximoNumero(col, branch),
          meses: Number((local.garantias || {}).meses) || 6,
          branch_id: branch,
          creado: new Date(),
          creado_por: req.user && req.user.username,
        };
        try {
          g._id = (await col.insertOne(g)).insertedId;
        } catch (e) {
          if (e.code !== 11000) throw e;
          g = await col.findOne(clave);
        }
      }
      if (g.del_status !== 1)
        hechas.push({ id: String(g._id), numero: g.numero, producto: g.producto.nombre, numero_serie: g.numero_serie });
    }
  }
  return hechas;
}

/* Se llevaron el producto: la garantía empieza a contar desde hoy. */
async function marcarEntregadas(base, venta_id) {
  await base
    .collection("garantias")
    .updateMany(
      { venta_id, venta_unidad: { $exists: true }, fecha_entrega: null, del_status: { $ne: 1 } },
      { $set: { fecha_entrega: hoyBA() } },
    );
}

module.exports = function garantias({
  express,
  protect,
  BaseModel,
  ObjectId,
  local,
}) {
  const router = express.Router();
  const cfg = local.garantias || {};
  const MESES = Number(cfg.meses) || 6;

  router.use(protect);

  const db = () => BaseModel.getDb();
  const col = async () => (await db()).collection("garantias");
  const oid = (v) =>
    v && ObjectId.isValid(String(v)) ? new ObjectId(String(v)) : null;
  const puede = (req, accion) => {
    const u = req.user || {};
    if (u.usertype === "super_admin" || u.usertype === "admin") return true;
    const a = (u.access && u.access.sales) || {};
    return accion === "borrar"
      ? a.delete === true
      : a.read === true || a.write === true;
  };
  const conVencimiento = (g) => {
    const vence = sumarMeses(
      g.fecha_entrega || g.fecha_venta,
      g.meses || MESES,
    );
    const vencida = !!vence && vence < hoyBA();
    return {
      ...g,
      id: String(g._id),
      vence,
      estado_mostrar: g.estado === "Activa" && vencida ? "Vencida" : g.estado,
    };
  };
  const ok = (res, data, message) =>
    res.json({ type: "success", message: message || "", data });
  const error = (res, status, message) =>
    res.status(status).json({ type: "error", message, data: null });

  /* Lee y valida lo que manda la pantalla. */
  async function desdeFormulario(body) {
    const cli = {};
    for (const c of CAMPOS_CLIENTE)
      cli[c] = texto(body.cliente && body.cliente[c]);
    // Comprador empresa (factura A): la razón social va en "nombre", sin apellido.
    cli.empresa = !!(body.cliente && body.cliente.empresa === true);
    if (!cli.nombre || (!cli.apellido && !cli.empresa))
      return { error: "Completá el nombre y el apellido del comprador/a." };

    const datos = {
      cliente_id: oid(body.cliente_id),
      cliente: cli,
      producto_id: oid(body.producto_id),
      producto: {
        nombre: texto(body.producto && body.producto.nombre, 150),
        categoria: texto(body.producto && body.producto.categoria, 60),
      },
      venta_id: oid(body.venta_id),
      venta_numero: texto(body.venta_numero, 40),
      numero_serie: texto(body.numero_serie, 60),
      fecha_venta: fechaISO(body.fecha_venta),
      fecha_entrega: fechaISO(body.fecha_entrega),
      vendedor: texto(body.vendedor, 60),
      notas: texto(body.notas, 1000),
      estado: ESTADOS.includes(body.estado) ? body.estado : "Activa",
    };
    if (
      datos.fecha_venta &&
      datos.fecha_entrega &&
      datos.fecha_entrega < datos.fecha_venta
    ) {
      return {
        error: "La fecha de entrega no puede ser anterior a la fecha de venta.",
      };
    }
    // Si viene un producto de Posnic, se toma su nombre y categoría actuales.
    if (datos.producto_id) {
      const item = await (
        await db()
      )
        .collection("items")
        .findOne({ _id: datos.producto_id });
      if (item) {
        datos.producto = {
          nombre: texto(
            item.name || item.item_name || datos.producto.nombre,
            150,
          ),
          categoria: texto(item.category_name || datos.producto.categoria, 60),
        };
      } else {
        datos.producto_id = null;
      }
    }
    return { datos };
  }

  /* Busca un cliente con el mismo DNI; si no hay, lo crea en Posnic copiando la
     forma del cliente "Walk-in" del local (así Posnic lo ve como uno más). */
  async function clienteParaGarantia(cli, branch, user) {
    const d = await db();
    const clientes = d.collection("customers");
    const digitos = (cli.dni || "").replace(/\D/g, "");
    if (digitos) {
      const todos = await clientes
        .find(
          { documento: { $exists: true, $ne: "" } },
          { projection: { documento: 1 } },
        )
        .toArray();
      const igual = todos.find(
        (x) => String(x.documento).replace(/\D/g, "") === digitos,
      );
      if (igual) return igual._id;
    }
    const molde = (await clientes.findOne({ name: /walk-?in/i })) || {};
    const ahora = new Date();
    const nuevo = {
      branch_id:
        molde.branch_id ||
        (ObjectId.isValid(branch) ? new ObjectId(branch) : branch),
      branch_name: molde.branch_name || "",
      license: molde.license,
      name: `${cli.nombre} ${cli.apellido}`.trim(),
      documento: cli.dni || "",
      observaciones: "",
      email: cli.email || "",
      phone: cli.celular || "",
      address: "",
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
      created_by: user && user.username,
      created_by_id: user && user._id,
      updated_by: user && user.username,
      updated_by_id: user && user._id,
    };
    const r = await clientes.insertOne(nuevo);
    return r.insertedId;
  }

  // Configuración para la pantalla y el certificado.
  router.get("/config", (req, res) => {
    ok(res, {
      meses: MESES,
      estados: ESTADOS,
      condiciones: cfg.condiciones || [],
      tienda: { nombre: local.nombre, ...(local.tienda || {}) },
      logo: local.logo ? `/slatt/locales/${local.id}/${local.logo}` : null,
      hoy: hoyBA(),
    });
  });

  // Listado. ?q= busca por comprador, DNI, producto, N° de serie o N° de garantía.
  router.get("/", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para ver garantías.");
    const filtro = { branch_id: sucursal(req), del_status: { $ne: 1 } };
    const q = texto(req.query.q, 80);
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const or = [
        { "cliente.nombre": rx },
        { "cliente.apellido": rx },
        { "cliente.dni": rx },
        { "producto.nombre": rx },
        { numero_serie: rx },
        { vendedor: rx },
      ];
      if (/^\d+$/.test(q)) or.push({ numero: Number(q) });
      filtro.$or = or;
    }
    if (req.query.cliente_id && oid(req.query.cliente_id))
      filtro.cliente_id = oid(req.query.cliente_id);
    if (req.query.venta_id && oid(req.query.venta_id))
      filtro.venta_id = oid(req.query.venta_id);
    const filas = await (
      await col()
    )
      .find(filtro)
      .sort({ numero: -1 })
      .limit(500)
      .toArray();
    ok(res, filas.map(conVencimiento));
  });

  // Datos para armar una garantía a partir de una venta de Posnic.
  router.get("/desde-venta/:ventaId", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para ver garantías.");
    const id = oid(req.params.ventaId);
    if (!id) return error(res, 400, "Venta inválida.");
    const d = await db();
    const venta = await d
      .collection("sales")
      .findOne({ _id: id, license: req.user && req.user.license });
    if (!venta) return error(res, 404, "No encontré esa venta.");

    let cliente = null;
    const cid = oid(venta.customer_id);
    if (cid) cliente = await d.collection("customers").findOne({ _id: cid });
    const esConsumidorFinal = !cliente || /walk-?in/i.test(cliente.name || "");
    const partes = (
      cliente && !esConsumidorFinal ? String(cliente.name || "") : ""
    )
      .trim()
      .split(/\s+/);

    const lineas = (venta.items || venta.sale_items || venta.cart || []).map(
      (it) => ({
        producto_id: String(it.item_id || it.id || it._id || ""),
        nombre: it.item_name || it.name || "",
        categoria: it.category_name || "",
        cantidad: it.item_quantity || it.quantity || 1,
      }),
    );
    const fecha = venta.date || venta.sale_date || venta.created_date;
    ok(res, {
      venta_id: String(venta._id),
      venta_numero: String(venta.sales_id || venta.sale_id || ""),
      cliente_id: cliente && !esConsumidorFinal ? String(cliente._id) : "",
      cliente:
        cliente && !esConsumidorFinal
          ? {
              nombre:
                partes.length > 1
                  ? partes.slice(0, -1).join(" ")
                  : partes[0] || "",
              apellido: partes.length > 1 ? partes[partes.length - 1] : "",
              dni: cliente.documento || "",
              email: cliente.email || "",
              celular: cliente.phone || "",
            }
          : null,
      productos: lineas,
      fecha_venta: fecha
        ? new Intl.DateTimeFormat("en-CA", {
            timeZone: "America/Argentina/Buenos_Aires",
          }).format(new Date(fecha))
        : hoyBA(),
      vendedor: venta.user_name || venta.created_by || "",
    });
  });

  // Productos del local (de Posnic) para elegir en la garantía.
  router.get("/productos", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para ver garantías.");
    const d = await db();
    const branch = sucursal(req);
    // Igual que Posnic: un producto borrado tiene del_status = 1 (borrado lógico).
    const filtro = { $and: [{ del_status: { $nin: [1, "1", true] } }] };
    if (branch && ObjectId.isValid(branch))
      filtro.$and.push({
        $or: [{ branch_id: new ObjectId(branch) }, { branch_id: branch }],
      });
    const items = await d
      .collection("items")
      .find(filtro, { projection: { name: 1, item_name: 1, category_name: 1 } })
      .sort({ name: 1 })
      .limit(2000)
      .toArray();
    ok(
      res,
      items.map((i) => ({
        id: String(i._id),
        nombre: i.name || i.item_name || "",
        categoria: i.category_name || "Otro",
      })),
    );
  });

  // Buscar clientes de Posnic por nombre, documento o teléfono.
  router.get("/clientes", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para ver garantías.");
    const q = texto(req.query.q, 60);
    if (!q) return ok(res, []);
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const d = await db();
    const filas = await d
      .collection("customers")
      .find({
        $and: [
          {
            $or: [
              { name: rx },
              { documento: rx },
              { phone: rx },
              { email: rx },
            ],
          },
          { name: { $not: /walk-?in/i } },
          { del_status: { $nin: [1, "1", true] } },
        ],
      })
      .limit(15)
      .toArray();
    ok(
      res,
      filas.map((c) => {
        const partes = String(c.name || "")
          .trim()
          .split(/\s+/);
        return {
          id: String(c._id),
          nombre_completo: c.name || "",
          nombre:
            partes.length > 1 ? partes.slice(0, -1).join(" ") : partes[0] || "",
          apellido: partes.length > 1 ? partes[partes.length - 1] : "",
          dni: c.documento || "",
          email: c.email || "",
          celular: c.phone || "",
        };
      }),
    );
  });

  // Vendedores usados últimamente (para autocompletar).
  router.get("/vendedores", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para ver garantías.");
    const v = await (
      await col()
    ).distinct("vendedor", { branch_id: sucursal(req), vendedor: { $ne: "" } });
    ok(res, v.slice(-20));
  });

  router.get("/:id", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para ver garantías.");
    const id = oid(req.params.id);
    const g =
      id &&
      (await (
        await col()
      ).findOne({
        _id: id,
        branch_id: sucursal(req),
        del_status: { $ne: 1 },
      }));
    if (!g) return error(res, 404, "No encontré esa garantía.");
    ok(res, conVencimiento(g));
  });

  router.post("/", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para hacer garantías.");
    const { datos, error: msg } = await desdeFormulario(req.body || {});
    if (msg) return error(res, 400, msg);
    const c = await col();
    const branch = sucursal(req);
    // "¿Guardar también como cliente?" -> sí: se crea en los clientes de Posnic
    // (o se asocia al que ya tenga ese DNI).
    if (!datos.cliente_id && req.body && req.body.crear_cliente) {
      datos.cliente_id = await clienteParaGarantia(
        datos.cliente,
        branch,
        req.user,
      );
    }
    const doc = {
      ...datos,
      numero: await proximoNumero(c, branch),
      meses: MESES,
      branch_id: branch,
      creado: new Date(),
      creado_por: req.user && req.user.username,
    };
    const r = await c.insertOne(doc);
    ok(
      res,
      conVencimiento({ ...doc, _id: r.insertedId }),
      "Garantía guardada.",
    );
  });

  router.put("/:id", async (req, res) => {
    if (!puede(req, "ver"))
      return error(res, 403, "No tenés permiso para modificar garantías.");
    const id = oid(req.params.id);
    if (!id) return error(res, 400, "Garantía inválida.");
    const { datos, error: msg } = await desdeFormulario(req.body || {});
    if (msg) return error(res, 400, msg);
    const c = await col();
    const r = await c.findOneAndUpdate(
      { _id: id, branch_id: sucursal(req), del_status: { $ne: 1 } },
      {
        $set: {
          ...datos,
          modificado: new Date(),
          modificado_por: req.user && req.user.username,
        },
      },
      { returnDocument: "after" },
    );
    const g = r && (r.value !== undefined ? r.value : r);
    if (!g) return error(res, 404, "No encontré esa garantía.");
    ok(res, conVencimiento(g), "Garantía guardada.");
  });

  router.delete("/:id", async (req, res) => {
    if (!puede(req, "borrar"))
      return error(res, 403, "Solo un administrador puede borrar garantías.");
    const id = oid(req.params.id);
    const r =
      id &&
      // Borrado lógico: queda en la base marcada, no se ve más.
      (await (
        await col()
      ).updateOne(
        { _id: id, branch_id: sucursal(req), del_status: { $ne: 1 } },
        {
          $set: {
            del_status: 1,
            borrada: new Date(),
            borrada_por: (req.user && req.user.username) || "",
          },
        },
      ));
    if (!r || !r.modifiedCount)
      return error(res, 404, "No encontré esa garantía.");
    ok(res, null, "Garantía borrada.");
  });

  return router;
};

module.exports.desdeVenta = desdeVenta;
module.exports.marcarEntregadas = marcarEntregadas;
