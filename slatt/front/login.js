/*
 * SLATT - elegir el comercio en la pantalla de login.
 *
 * Cada comercio tiene su propia base y su propia dirección
 * (http://honeywhale.localhost:3000, http://globaltech.localhost:3001, ...).
 * Arriba del login aparecen todos: el que está marcado es en el que vas a
 * entrar; tocar otro lleva a su login. Con un solo comercio no se muestra nada.
 */
(function () {
  function escapar(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function armar(lista) {
    var form = document.getElementById("login_form");
    if (!form || !lista || lista.length < 2) return;
    var actual = lista.filter(function (l) { return l.actual; })[0];
    var div = document.createElement("div");
    div.id = "slatt_elegir_local";
    var html = '<div class="sel-titulo">¿En qué local entrás?</div><div class="sel-lista">';
    lista.forEach(function (l) {
      html +=
        '<a class="sel-local' + (l.actual ? " actual" : "") + '" data-id="' + escapar(l.id) +
        '" href="' + (l.actual ? "javascript:void(0)" : escapar(l.url) + "/public/login.html") + '">' +
        (l.logo
          ? '<img src="' + escapar(l.logo) + '" alt="">'
          : "") +
        "<span>" + escapar(l.nombre) + "</span></a>";
    });
    html += "</div>";
    div.innerHTML = html;
    form.parentNode.insertBefore(div, form);
    if (actual) {
      var h4 = form.querySelector("h4");
      if (h4) h4.textContent = "Entrar a " + actual.nombre;
      document.title = actual.nombre + " · Slatt";
    }
    // Un logo que no carga (el otro comercio apagado) no deja un ícono roto.
    Array.prototype.forEach.call(div.querySelectorAll("img"), function (img) {
      img.addEventListener("error", function () { img.remove(); });
    });
  }

  function cargar() {
    fetch("/api/slatt/locales", { credentials: "same-origin" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (r) { if (r && r.data) armar(r.data); })
      .catch(function () { /* sin selector: el login anda igual */ });
  }

  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", cargar);
  else cargar();
})();
