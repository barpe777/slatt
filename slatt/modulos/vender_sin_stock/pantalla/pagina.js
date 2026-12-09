/*
 * Módulo VENDER SIN STOCK (pantalla).
 *
 * El servidor ya deja vender artículos sin stock (ver api.js). Acá:
 *   - al abrir la venta se pide que se preparen los artículos nuevos
 *   - en cada renglón donde la cantidad supera el stock del sistema aparece
 *     "Figura sin stock", y la primera vez sale un aviso amarillo (no bloquea)
 *
 * Sirve igual para la grilla, el buscador y la carga por código: todos terminan
 * en la misma tabla de la venta.
 */
(function () {
  "use strict";

  var TEXTO = "Figura sin stock";
  var avisados = {};
  var preparadoEn = 0;

  function preparar() {
    var ahora = Date.now();
    if (ahora - preparadoEn < 60 * 1000) return;
    preparadoEn = ahora;
    Slatt.api("POST", "slatt/vender_sin_stock/preparar", {}).catch(function (e) {
      console.warn("[slatt] vender_sin_stock: " + e.message);
    });
  }

  function texto(id) {
    var el = document.getElementById(id);
    return el ? String(el.textContent || "").trim() : "";
  }
  function numero(v) {
    var n = parseFloat(v);
    return isNaN(n) ? 0 : n;
  }

  function revisar() {
    var enDevolucion = window.PosnicPro && PosnicPro.sales && PosnicPro.sales.SaleAction === "return";
    var vistos = {};
    var nombres = document.querySelectorAll("#sales_new [id^='addSalesLineItemName_']");
    for (var i = 0; i < nombres.length; i++) {
      var celda = nombres[i];
      var id = celda.id.slice("addSalesLineItemName_".length);
      var qtyInput = document.getElementById("touchsale_item_qty" + id);
      var cantidad = qtyInput ? numero(qtyInput.value) : 0;
      var stock = numero(texto("addSalesLineavailableQty_" + id));
      var controla = texto("trackInventory_" + id) === "true";
      var falta = !enDevolucion && controla && cantidad > 0 && cantidad > stock;
      var marca = celda.querySelector(".vss-aviso");
      if (falta) {
        vistos[id] = true;
        if (!marca) {
          marca = document.createElement("span");
          marca.className = "vss-aviso";
          marca.textContent = TEXTO;
          marca.title = "El sistema tiene " + stock + " en stock. Se vende igual; el stock queda en negativo.";
          celda.appendChild(marca);
        }
        if (!avisados[id]) {
          avisados[id] = true;
          var nombre = celda.getAttribute("data-id") || String(celda.textContent || "").replace(TEXTO, "").trim();
          if (typeof PosnicPro.alert === "function") {
            PosnicPro.alert("warning", TEXTO + ": " + nombre);
          }
        }
      } else if (marca) {
        marca.parentNode.removeChild(marca);
      }
    }
    for (var k in avisados) if (!vistos[k]) delete avisados[k];
  }

  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) {
      preparar();
      revisar();
    }
  }, 500);
})();
