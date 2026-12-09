"use strict";
/*
 * Módulo VENDER SIN STOCK
 *
 * Para locales donde el stock del sistema no siempre está al día: un artículo que
 * figura con 0 (o con menos de lo que se vende) igual se puede agregar a la venta.
 * La pantalla avisa "Figura sin stock" pero no lo bloquea.
 *
 * Usa la opción de Posnic "permitir stock negativo" de cada artículo
 * (items.negative_stock), que es lo que miran tanto la pantalla de venta como el
 * servidor al guardar. El stock se sigue descontando: puede quedar en negativo y
 * así se ve en los movimientos de stock.
 *
 * Los artículos que este módulo cambió quedan marcados con slatt_sin_stock: true,
 * para poder volver atrás si un día el local lo saca de sus módulos.
 *
 *   POST /api/slatt/vender_sin_stock/preparar   pone la opción en los artículos que falten
 *
 * Se corre solo al arrancar, cada 5 minutos y cada vez que se abre la venta, así
 * también quedan cubiertos los artículos nuevos (cargados a mano o desde Excel).
 */

const CADA = 5 * 60 * 1000;

module.exports = function venderSinStock({ express, protect, BaseModel, local }) {
  const router = express.Router();
  router.use(protect);

  async function preparar() {
    const db = await BaseModel.getDb();
    const r = await db
      .collection("items")
      .updateMany(
        { negative_stock: { $ne: true } },
        { $set: { negative_stock: true, slatt_sin_stock: true } },
      );
    return r.modifiedCount || 0;
  }

  let corriendo = null;
  const prepararUnaVez = () => {
    if (!corriendo) {
      corriendo = preparar().finally(() => {
        corriendo = null;
      });
    }
    return corriendo;
  };

  const avisar = (n) => {
    if (n)
      console.log(
        `[slatt] vender_sin_stock (${local.id}): ${n} artículos ahora se pueden vender sin stock`,
      );
  };
  const enSegundoPlano = () =>
    prepararUnaVez()
      .then(avisar)
      .catch((e) => console.error("[slatt] vender_sin_stock: " + e.message));

  // Al arrancar la base puede no estar lista todavía: se espera un poco.
  setTimeout(enSegundoPlano, 5000).unref?.();
  setInterval(enSegundoPlano, CADA).unref?.();

  router.post("/preparar", async (req, res) => {
    try {
      const n = await prepararUnaVez();
      avisar(n);
      res.json({ type: "success", data: { cambiados: n } });
    } catch (e) {
      res.status(500).json({ type: "error", message: e.message });
    }
  });

  return router;
};
