/*
 * Módulo VENTA SIMPLE (pantalla).
 *
 * En el cobro agrega "Persona que entrega" (quién del local hizo la venta).
 * Se elige antes de guardar y, cuando Posnic guarda la venta, se anota en ella.
 */
(function () {
  "use strict";

  var API = "slatt/venta_simple";
  var personas = [];
  var yo = null;
  var elegida = null; // la última elegida queda para la venta siguiente

  function ponerCampo() {
    var tender = document.getElementById("tenderpage");
    var formas = document.getElementById("payment_id");
    if (!tender || !formas || tender.querySelector(".vs-entrega")) return;
    var div = document.createElement("div");
    div.className = "vs-entrega";
    div.innerHTML =
      '<label for="vs_persona">Persona que entrega</label>' +
      '<select id="vs_persona" class="form-control"></select>';
    formas.parentNode.insertBefore(div, formas);
    llenar();
  }

  function llenar() {
    var sel = document.getElementById("vs_persona");
    if (!sel) return;
    var actual = elegida || sel.value || yo;
    sel.innerHTML = personas
      .map(function (p) {
        return (
          '<option value="' +
          Slatt.escapar(p.id) +
          '">' +
          Slatt.escapar(p.nombre) +
          "</option>"
        );
      })
      .join("");
    if (actual) sel.value = actual;
  }

  document.addEventListener("change", function (e) {
    if (e.target && e.target.id === "vs_persona") elegida = e.target.value;
  });

  // Cuando Posnic guarda una venta nueva (POST "sales"), se anota quién entregó.
  function engancharGuardado() {
    if (!window.PosnicPro || !PosnicPro.post || PosnicPro.post._slatt) return;
    var original = PosnicPro.post;
    var envuelto = function (params, alTerminar) {
      var args = Array.prototype.slice.call(arguments);
      var sel = document.getElementById("vs_persona");
      var persona = sel ? sel.value : null;
      if (
        params &&
        params.url === "sales" &&
        persona &&
        typeof alTerminar === "function"
      ) {
        args[1] = function (r) {
          var id = r && r.type === "success" && r.data && r.data.sales_id;
          if (id) {
            Slatt.api("POST", API + "/entrega", {
              venta_id: id,
              usuario_id: persona,
            }).catch(function (e) {
              Slatt.aviso(
                "error",
                "La venta se guardó, pero no quién la entregó: " + e.message,
              );
            });
          }
          return alTerminar.apply(this, arguments);
        };
      }
      return original.apply(this, args);
    };
    envuelto._slatt = true;
    PosnicPro.post = envuelto;
  }

  Slatt.api("GET", API + "/personas").then(function (r) {
    personas = (r && r.personas) || [];
    yo = r && r.yo;
    llenar();
  });

  // Las formas de pago en el orden del mostrador (las que no están, al final).
  var ORDEN = ["cash", "crédito", "débito", "mercadopago", "transferencia"];
  function ordenarFormas() {
    var cont = document.getElementById("payment_id");
    if (!cont) return;
    var hijos = Array.prototype.slice.call(cont.children);
    var pos = function (div) {
      var input = div.querySelector("input");
      // El id es la forma de pago (Posnic a veces pisa el value de todos).
      var i = input ? ORDEN.indexOf(String(input.id).toLowerCase()) : -1;
      return i === -1 ? 99 : i;
    };
    var ordenados = hijos.slice().sort(function (a, b) {
      return pos(a) - pos(b);
    });
    if (
      ordenados.some(function (d, i) {
        return d !== hijos[i];
      })
    )
      ordenados.forEach(function (d) {
        cont.appendChild(d);
      });
  }

  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) {
      engancharGuardado();
      ponerCampo();
      ordenarFormas();
    }
  }, 500);
})();
