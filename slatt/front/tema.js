/*
 * SLATT - tema "simple".
 *
 * Cambia el marco de Posnic (barra lateral + barra de arriba) por:
 *   - una barra oscura con el nombre del local y pestañas (local.json -> "barra")
 *   - una línea con quién está usando el sistema
 *   - páginas de menú: una lista de botones grandes por sección (#/<id de la pestaña>)
 *
 * Las pantallas en sí (artículos, venta, caja...) siguen siendo las de Posnic.
 *
 * Formato de cada pestaña en local.json:
 *   { "id": "abm", "texto": "ABM", "botones": [ { "texto": "Artículos", "ir": "items" } ] }
 *   { "id": "ventas", "texto": "Ventas", "ir": "sales/new" }       (va directo, sin menú)
 *   { "id": "salir", "texto": "Salir", "accion": "salir" }
 *   "solo_admin": true en una pestaña o botón lo oculta para el resto.
 */
(function () {
  "use strict";

  function esAdmin() {
    var t = (window.PosnicPro && PosnicPro.local.get("usertype")) || "";
    return t === "super_admin" || t === "admin";
  }

  function visibles(lista) {
    var admin = esAdmin();
    return (lista || []).filter(function (x) {
      return !x.solo_admin || admin;
    });
  }

  function hashActual() {
    return (location.hash || "").replace(/^#\/?/, "");
  }

  /* La pestaña que corresponde a la pantalla abierta: la que tenga el destino más largo que coincida. */
  function pestanaDe(barra, h) {
    var mejor = null;
    var largo = -1;
    function probar(tab, destino) {
      if (!destino) return;
      if (h === destino || h.indexOf(destino + "/") === 0) {
        if (destino.length > largo) {
          largo = destino.length;
          mejor = tab;
        }
      }
    }
    barra.forEach(function (tab) {
      probar(tab, tab.id);
      probar(tab, tab.ir);
      (tab.botones || []).forEach(function (b) {
        probar(tab, b.ir);
      });
    });
    return mejor;
  }

  function armarBarra(local) {
    var barra = visibles(local.barra);
    var div = document.createElement("div");
    div.id = "slatt_barra";
    var html =
      '<div class="sb-nombre">' +
      Slatt.escapar(local.nombre_barra || local.nombre_corto) +
      "</div>" +
      '<nav class="sb-pestanas">';
    barra.forEach(function (tab) {
      var href = tab.accion ? "javascript:void(0)" : "#/" + (tab.ir || tab.id);
      html +=
        '<a class="sb-pestana" data-pestana="' +
        Slatt.escapar(tab.id) +
        '" href="' +
        href +
        '"' +
        (tab.accion ? ' data-accion="' + Slatt.escapar(tab.accion) + '"' : "") +
        ">" +
        Slatt.escapar(tab.texto) +
        "</a>";
    });
    html += "</nav>";
    div.innerHTML = html;

    var usuario = document.createElement("div");
    usuario.id = "slatt_usuario";
    var nombre =
      [
        PosnicPro.local.get("userfirstname"),
        PosnicPro.local.get("userlastname"),
      ]
        .filter(Boolean)
        .join(" ") ||
      PosnicPro.local.get("username") ||
      "";
    usuario.textContent =
      (esAdmin() ? "Administrador: " : "Vendedor: ") + nombre;

    var rightbar = document.querySelector(".rightbar");
    if (rightbar) {
      rightbar.insertBefore(usuario, rightbar.firstChild);
      rightbar.insertBefore(div, usuario);
    } else {
      document.body.insertBefore(div, document.body.firstChild);
    }

    div.addEventListener("click", function (e) {
      var a = e.target.closest("[data-accion]");
      if (!a) return;
      e.preventDefault();
      if (a.getAttribute("data-accion") === "salir") {
        var salir = document.getElementById("logout");
        if (salir) salir.click();
      }
    });

    function marcar() {
      var tab = pestanaDe(barra, hashActual());
      if (!tab) return; // pantalla sin pestaña: queda marcada la anterior
      $("#slatt_barra .sb-pestana").removeClass("activa");
      $('#slatt_barra .sb-pestana[data-pestana="' + tab.id + '"]').addClass(
        "activa",
      );
    }
    window.addEventListener("hashchange", marcar);
    marcar();
  }

  /* Una página de menú por cada pestaña con botones: PosnicPro.<id>.showDataTablePage */
  function armarMenus(local) {
    var cont = document.getElementById("units");
    var padre = cont ? cont.parentNode : document.querySelector(".rightbar");
    visibles(local.barra).forEach(function (tab) {
      if (!tab.botones) return;
      var pag = document.createElement("div");
      pag.className = "vertical-layout page_loader slatt-menu-pagina";
      pag.id = "slatt_menu_" + tab.id;
      pag.style.display = "none";
      var html =
        '<div class="sm-titulo">' +
        Slatt.escapar(tab.titulo || tab.texto) +
        '</div><div class="sm-botones">';
      visibles(tab.botones).forEach(function (b) {
        html +=
          '<a class="sm-boton" href="#/' +
          Slatt.escapar(b.ir) +
          '">' +
          Slatt.escapar(b.texto) +
          "</a>";
      });
      html += "</div>";
      pag.innerHTML = html;
      padre.appendChild(pag);
      window.PosnicPro[tab.id] = {
        showDataTablePage: function () {
          Slatt.mostrarPagina(pag.id);
          document.title =
            (tab.titulo || tab.texto) + " - " + local.nombre_corto;
        },
      };
    });
  }

  Slatt.tema = {
    /* Rutas propias del tema, para volver a rutear si la página se abrió directo en una. */
    rutas: function (local) {
      return (local.barra || [])
        .filter(function (t) {
          return t.botones;
        })
        .map(function (t) {
          return t.id;
        });
    },
    iniciar: function (local) {
      document.body.classList.add("slatt-simple");
      armarBarra(local);
      armarMenus(local);
      // El panel de Posnic no se usa: la portada es la que diga el local.
      function portada() {
        var h = hashActual();
        if (!h || h === "dashboard") {
          location.replace("#/" + (local.inicio || "sales/new"));
        }
      }
      window.addEventListener("hashchange", portada);
      portada();
    },
    /* Después de cargar los módulos: el pie (versión y "Acerca de Posnic", que queda
       por la licencia AGPL) va al final de la página. */
    terminar: function () {
      var pie = document.querySelector(".posnic-app-footer");
      if (pie && pie.parentNode) {
        pie.parentNode.appendChild(pie);
      }
    },
  };
})();
