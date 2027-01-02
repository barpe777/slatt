/*
 * SLATT - celular (va con celular.css).
 *
 * Con la pantalla angosta:
 *   - En la venta, una barra fija abajo con cuántos artículos van, el total y el
 *     botón para cobrar (el mismo "Pagar" de Posnic). Tocando el total baja al
 *     carrito.
 *   - Mientras se escribe en un campo (teclado del celular abierto) se esconden la
 *     botonera y la barra de cobro, para que no tapen lo que se está escribiendo.
 *
 * En la PC no hace nada: todo depende de la misma medida que celular.css.
 */
(function () {
  "use strict";

  var angosta = window.matchMedia("(max-width: 767px)");

  function enVenta() {
    var h = (location.hash || "").replace(/^#\/?/, "");
    if (!/^sales\/(new|[^/]+\/edit)/.test(h)) return false;
    var pag = document.getElementById("sales_new");
    return !!(pag && pag.offsetParent);
  }

  /* El botón de cobrar que Posnic muestra ahora (Pagar, o Devolver en una devolución). */
  function botonCobrar() {
    var caja = document.getElementById("edit_style_button");
    if (!caja) return null;
    var candidatos = caja.querySelectorAll(
      "#check_button, .change-pay-text, .save_return_submit",
    );
    for (var i = candidatos.length - 1; i >= 0; i--) {
      if (candidatos[i].offsetParent) return candidatos[i];
    }
    return null;
  }

  function texto(el) {
    return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  function armarCobro() {
    var div = document.createElement("div");
    div.id = "slatt_cobro";
    div.innerHTML =
      '<button type="button" class="sc-resumen" title="Ver la venta">' +
      '<span class="sc-cuantos"></span><span class="sc-total"></span></button>' +
      '<button type="button" class="sc-cobrar">Cobrar</button>';
    document.body.appendChild(div);

    div.querySelector(".sc-resumen").addEventListener("click", function () {
      var carrito = document.getElementById("instance-view");
      if (carrito) carrito.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    div.querySelector(".sc-cobrar").addEventListener("click", function () {
      var b = botonCobrar();
      if (b) b.click();
    });

    var ultimo = "";
    function actualizar() {
      var activo = angosta.matches && enVenta();
      document.body.classList.toggle("slatt-en-venta", activo);
      if (!activo) {
        document.body.classList.remove("slatt-cobro-visible");
        return;
      }
      var pag = document.getElementById("sales_new");
      var cant = texto(pag.querySelector(".sale-cart-quantity")) || "0";
      var signo = texto(pag.querySelector("#pay_total_hide .display-currency")) || "$";
      var total = texto(document.getElementById("sales_new_grand_total")) || "0.00";
      var b = botonCobrar();
      var hay = Number(String(cant).replace(",", ".")) > 0 && !!b;
      var estado = [cant, signo, total, hay, texto(b)].join("|");
      document.body.classList.toggle("slatt-cobro-visible", hay);
      if (estado === ultimo) return;
      ultimo = estado;
      div.classList.toggle("hay", hay);
      div.querySelector(".sc-cuantos").textContent =
        cant + (cant === "1" ? " artículo" : " artículos") + " · ver venta";
      div.querySelector(".sc-total").textContent = signo + " " + total;
      // "Pagar" de Posnic se llama "Cobrar" acá; en una devolución queda su texto.
      var t = texto(b);
      div.querySelector(".sc-cobrar").textContent =
        !t || /^pagar$|^pay$/i.test(t) ? "Cobrar" : t;
    }
    // Liviano: unas pocas lecturas de texto cada medio segundo, solo con la
    // pantalla angosta.
    setInterval(function () {
      if (angosta.matches || document.body.classList.contains("slatt-en-venta")) {
        actualizar();
      }
    }, 500);
    window.addEventListener("hashchange", actualizar);
    actualizar();
  }

  /* Teclado abierto: sin botonera ni barra de cobro encima. */
  function cuidarTeclado() {
    function esCampo(el) {
      if (!el || !el.tagName) return false;
      if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
      if (el.tagName !== "INPUT") return el.isContentEditable;
      return !/^(button|submit|checkbox|radio|range|color|file|reset|image)$/i.test(
        el.type || "",
      );
    }
    document.addEventListener("focusin", function (e) {
      if (angosta.matches && esCampo(e.target)) {
        document.body.classList.add("slatt-teclado");
      }
    });
    document.addEventListener("focusout", function () {
      // Si el foco pasa a otro campo, el focusin siguiente lo vuelve a poner.
      setTimeout(function () {
        if (!esCampo(document.activeElement)) {
          document.body.classList.remove("slatt-teclado");
        }
      }, 50);
    });
  }

  /* Panel lateral de Posnic abierto: clase en el body, para que celular.css esconda
     la barra de cobro sin usar body:has(...), que es muy lento en esta página. */
  function avisarPanelAbierto() {
    function revisar() {
      document.body.classList.toggle(
        "slatt-panel-abierto",
        !!document.querySelector(".infobar-settings-sidebar.sidebarshow"),
      );
    }
    var ojo = new MutationObserver(revisar);
    document.querySelectorAll(".infobar-settings-sidebar").forEach(function (p) {
      ojo.observe(p, { attributes: true, attributeFilter: ["class"] });
    });
    revisar();
  }

  Slatt.celular = {
    iniciar: function () {
      armarCobro();
      cuidarTeclado();
      avisarPanelAbierto();
    },
  };
})();
