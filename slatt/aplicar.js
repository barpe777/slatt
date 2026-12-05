"use strict";
/*
 * Aplica la configuración de un local (slatt/locales/<id>/local.json) a la base de Posnic.
 *
 *   POST /api/slatt/aplicar      (solo administradores)
 *
 * Es seguro correrlo más de una vez: solo agrega lo que falta y vuelve a poner los
 * ajustes del local. No borra ventas, clientes ni productos.
 *
 * Hace:
 *   1. ajustes_posnic  -> funciones de Posnic prendidas/apagadas para este local
 *   2. formas_de_pago  -> agrega las que falten y apaga las que no están en la lista
 *                         (Efectivo y Tarjeta son las "Cash"/"Card" de Posnic)
 *   3. categorias      -> crea las que falten
 *   4. roles           -> crea o actualiza los roles del local (ej. Vendedor)
 *
 *   GET /api/slatt/aplicar/estado   ¿ya se aplicó esta versión de local.json?
 *
 * Cuando entra un administrador y local.json es nuevo o cambió, la pantalla lo aplica
 * sola (slatt/front/slatt.js), así un comercio recién creado queda configurado.
 * Lo aplicado se anota en la colección "slatt_estado" (huella de local.json).
 */

const crypto = require("crypto");

/* Posnic usa estos dos valores internamente (el cierre de caja busca 'Cash'), así que
   no se renombran: se muestran traducidos en pantalla. */
const PAGOS_POSNIC = { efectivo: "Cash", tarjeta: "Card" };

module.exports = function aplicarLocal({
  protect,
  BaseModel,
  ObjectId,
  express,
  local,
}) {
  const router = express.Router();
  router.use(protect);

  // Huella de la configuración que se aplica: si cambia local.json (o base.json), cambia.
  const huella = crypto
    .createHash("sha1")
    .update(
      JSON.stringify([
        local.ajustes_posnic,
        local.formas_de_pago,
        local.categorias,
        local.roles,
        local.cajas,
      ]),
    )
    .digest("hex");
  const estado = async () =>
    (await BaseModel.getDb()).collection("slatt_estado");

  router.get("/estado", async (req, res) => {
    const u = req.user || {};
    const admin = ["super_admin", "admin"].includes(u.usertype);
    const e = await (await estado()).findOne({ _id: "aplicar:" + local.id });
    res.json({
      type: "success",
      data: { al_dia: !!(e && e.huella === huella), admin },
    });
  });

  router.post("/", async (req, res) => {
    const u = req.user || {};
    if (!["super_admin", "admin"].includes(u.usertype)) {
      return res.status(403).json({
        type: "error",
        message:
          "Solo un administrador puede aplicar la configuración del local.",
        data: null,
      });
    }
    try {
      const db = await BaseModel.getDb();
      const branchId =
        req.tenantContext?.branchId ||
        (Array.isArray(u.branch_access) && u.branch_access[0]?.branch_id);
      const bid = ObjectId.isValid(String(branchId))
        ? new ObjectId(String(branchId))
        : branchId;
      const branch = await db.collection("branches").findOne({ _id: bid });
      if (!branch) throw new Error("No encontré la sucursal actual.");
      const license = branch.license || u.license;
      const ahora = new Date();
      const quien = {
        created_by: u.username,
        created_by_id: u._id,
        updated_by: u.username,
        updated_by_id: u._id,
      };
      const hecho = [];

      // 1. Ajustes de Posnic
      // first_run_decided: la bienvenida de Posnic ya no aparece (su "Ahora no" carga
      // productos y ventas de muestra, y un comercio de Slatt arranca vacío).
      const ajustes = {
        ...(local.ajustes_posnic || {}),
        first_run_done: true,
        first_run_decided: true,
      };
      if (local.zona_horaria) ajustes.time_zone = local.zona_horaria;
      if (local.nombre_corto) ajustes.branch_name = local.nombre_corto;
      await db
        .collection("branches")
        .updateOne({ _id: bid }, { $set: ajustes });
      hecho.push(`${Object.keys(ajustes).length} ajustes de funciones`);

      // 1b. Cajas registradoras (Posnic las guarda en branch.register)
      const cajas = Array.isArray(branch.register) ? branch.register : [];
      const faltan = (local.cajas || []).filter(
        (n) => !cajas.some((c) => String(c.register_name).trim() === n),
      );
      if (faltan.length) {
        await db.collection("branches").updateOne(
          { _id: bid },
          {
            $push: {
              register: {
                $each: faltan.map((n) => ({
                  register_id: new ObjectId(),
                  register_name: n,
                })),
              },
            },
          },
        );
        hecho.push(`cajas: ${faltan.join(", ")}`);
      }

      // 2. Formas de pago
      const pagos = db.collection("payment_method");
      const existentes = await pagos
        .find({ branch_id: { $in: [bid, String(bid)] } })
        .toArray();
      const molde = existentes[0];
      let nuevasFormas = 0;
      for (const nombre of local.formas_de_pago || []) {
        const valor = PAGOS_POSNIC[nombre.toLowerCase()] || nombre;
        if (
          existentes.some(
            (p) =>
              String(p.payment_value).toLowerCase() === valor.toLowerCase(),
          )
        )
          continue;
        const id = new ObjectId();
        await pagos.insertOne({
          _id: id,
          branch_id: molde ? molde.branch_id : bid,
          license,
          payment_field: valor,
          payment_value: valor,
          payment_fields: [{ field_id: String(id), field_value: valor }],
          enabled: true,
          created_by: u.username,
          created_date: ahora,
          updated_date: ahora,
        });
        nuevasFormas++;
      }
      if (nuevasFormas) hecho.push(`${nuevasFormas} formas de pago nuevas`);
      // Las que el local no usa se apagan (no se borran: puede haber ventas con ellas).
      if (Array.isArray(local.formas_de_pago)) {
        const usadas = local.formas_de_pago.map((n) =>
          (PAGOS_POSNIC[n.toLowerCase()] || n).toLowerCase(),
        );
        const apagar = existentes.filter(
          (p) =>
            p.enabled !== false &&
            !usadas.includes(String(p.payment_value).toLowerCase()),
        );
        const prender = existentes.filter(
          (p) =>
            p.enabled === false &&
            usadas.includes(String(p.payment_value).toLowerCase()),
        );
        for (const p of apagar)
          await pagos.updateOne(
            { _id: p._id },
            { $set: { enabled: false, updated_date: ahora } },
          );
        for (const p of prender)
          await pagos.updateOne(
            { _id: p._id },
            { $set: { enabled: true, updated_date: ahora } },
          );
        if (apagar.length)
          hecho.push(
            `formas de pago apagadas: ${apagar.map((p) => p.payment_value).join(", ")}`,
          );
      }

      // 3. Categorías
      const cats = db.collection("categories");
      let nuevasCats = 0;
      for (const nombre of local.categorias || []) {
        const ya = await cats.findOne({ name: nombre, branch_id: bid });
        if (ya) continue;
        await cats.insertOne({
          name: nombre,
          discount_amount: "0",
          discount_percentage: 0,
          description: "",
          image: "category.svg",
          branch_id: bid,
          branch_name: branch.branch_name || "",
          license,
          created_date: ahora,
          updated_date: ahora,
          ...quien,
        });
        nuevasCats++;
      }
      if (nuevasCats) hecho.push(`${nuevasCats} categorías nuevas`);

      // 4. Roles
      const roles = db.collection("roles");
      for (const r of local.roles || []) {
        await roles.updateOne(
          { key: r.clave, license },
          {
            $set: {
              name: r.nombre,
              description: r.descripcion || "",
              access: r.access,
              branch_scope: "all",
              is_system: false,
              updated_date: ahora,
            },
            $setOnInsert: { key: r.clave, license, created_date: ahora },
          },
          { upsert: true },
        );
      }
      if ((local.roles || []).length)
        hecho.push(
          `roles: ${(local.roles || []).map((r) => r.nombre).join(", ")}`,
        );

      await (await estado()).updateOne(
        { _id: "aplicar:" + local.id },
        { $set: { huella, fecha: ahora, por: u.username } },
        { upsert: true },
      );
      res.json({
        type: "success",
        message: `Configuración de ${local.nombre} aplicada: ${hecho.join(", ")}.`,
        data: { hecho },
      });
    } catch (e) {
      console.error("[slatt] aplicar:", e);
      res.status(500).json({ type: "error", message: e.message, data: null });
    }
  });

  return router;
};
