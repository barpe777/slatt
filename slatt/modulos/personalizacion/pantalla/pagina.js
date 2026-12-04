/*
 * Módulo PERSONALIZACIÓN (pantalla): #/personalizacion
 *
 * "Tamaño de letras": agranda todo el sistema (letras, botones y tablas juntos,
 * para que nada se desarme). Pequeño es el tamaño de siempre.
 * Se guarda por usuario en esta computadora.
 */
(function () {
  "use strict";

  var TAMANOS = { pequeno: 1, mediano: 1.12, grande: 1.25 };

  function clave() {
    var u = (window.PosnicPro && PosnicPro.local.get("username")) || "";
    return "slatt_tamano_letra:" + u;
  }
  function actual() {
    var t = localStorage.getItem(clave());
    return TAMANOS[t] ? t : "pequeno";
  }
  function aplicar(t) {
    document.body.style.zoom = TAMANOS[t] === 1 ? "" : String(TAMANOS[t]);
    var botones = document.querySelectorAll("#pz_tamanos .pz-opcion");
    for (var i = 0; i < botones.length; i++) {
      botones[i].classList.toggle(
        "activa",
        botones[i].getAttribute("data-tamano") === t,
      );
    }
    // La barra fija vuelve a medirse con el tamaño nuevo.
    window.dispatchEvent(new Event("resize"));
  }

  document.getElementById("pz_tamanos").addEventListener("click", function (e) {
    var b = e.target.closest(".pz-opcion");
    if (!b) return;
    var t = b.getAttribute("data-tamano");
    localStorage.setItem(clave(), t);
    aplicar(t);
  });

  PosnicPro.personalizacion = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("personalizacion");
      document.title =
        "Personalización - " +
        (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      aplicar(actual());
    },
  };

  aplicar(actual());
})();
