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
 *   "icono": "caja" (opcional) elige el dibujito de la pestaña en el celular; si no
 *   está, sale del id (abm, articulos, ventas, caja, garantias, config, salir, stock,
 *   reportes).
 *   "solo_admin": true en una pestaña o botón lo oculta para el resto.
 *   "solo_jefes": true lo muestra solo a los jefes (el admin y la lista "jefes" de
 *   base.json / local.json): queda oculto hasta que el módulo reporte_dia confirma
 *   que el usuario es jefe y pone la clase "slatt-jefe" en <body>.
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

  /* Dibujitos de las pestañas para la botonera de abajo del celular (trazos como
     los íconos feather que ya usa Posnic). En la PC no se muestran. */
  var ICONOS = {
    abm: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    stock: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    ventas: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
    caja: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
    reportes: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
    garantias: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    config: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    salir: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    otro: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  };
  ICONOS.articulos = ICONOS.productos = ICONOS.prendas = ICONOS.abm;
  ICONOS.vender = ICONOS.ventas;
  ICONOS.plata = ICONOS.reportes;
  function icono(tab) {
    var trazo = ICONOS[tab.icono] || ICONOS[tab.id] || ICONOS.otro;
    return (
      '<svg class="sb-icono" viewBox="0 0 24 24" aria-hidden="true" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      trazo +
      "</svg>"
    );
  }

  /*
   * En el celular, a los jefes les queda la plata a un toque: una pestaña más
   * ("Plata") que abre el Reporte del día, si el local lo tiene en su barra. Va
   * al lado de la pestaña que lo contiene y queda oculta hasta que se confirma que
   * el usuario es jefe (igual que el botón). En la PC no se muestra.
   */
  function conPestanaPlata(barra) {
    var contiene = null;
    barra.forEach(function (tab) {
      (tab.botones || []).forEach(function (b) {
        if (b.ir === "reporte_dia" && !contiene) contiene = tab;
      });
    });
    if (!contiene) return barra;
    var copia = barra.slice();
    copia.splice(copia.indexOf(contiene) + 1, 0, {
      id: "plata",
      texto: "Plata",
      icono: "reportes",
      ir: "reporte_dia",
      solo_jefes: true,
      solo_celular: true,
    });
    return copia;
  }

  function armarBarra(local) {
    var barra = conPestanaPlata(visibles(local.barra));
    var div = document.createElement("div");
    div.id = "slatt_barra";
    var nombre =
      [
        PosnicPro.local.get("userfirstname"),
        PosnicPro.local.get("userlastname"),
      ]
        .filter(Boolean)
        .join(" ") ||
      PosnicPro.local.get("username") ||
      "";
    var html =
      '<a class="sb-marca" href="#/' +
      Slatt.escapar(local.inicio || "sales/new") +
      '">' +
      (local.logo_barra || local.logo
        ? '<img class="sb-logo" src="' +
          Slatt.escapar(local.logo_barra || local.logo) +
          '" alt="">'
        : "") +
      '<span class="sb-nombre">' +
      Slatt.escapar(local.nombre_barra || local.nombre_corto) +
      "</span></a>" +
      '<nav class="sb-pestanas">';
    barra.forEach(function (tab) {
      var href = tab.accion ? "javascript:void(0)" : "#/" + (tab.ir || tab.id);
      html +=
        '<a class="sb-pestana" data-pestana="' +
        Slatt.escapar(tab.id) +
        '" href="' +
        href +
        '"' +
        (tab.solo_jefes ? " data-solo-jefes" : "") +
        (tab.solo_celular ? " data-solo-celular" : "") +
        (tab.accion ? ' data-accion="' + Slatt.escapar(tab.accion) + '"' : "") +
        ">" +
        icono(tab) +
        '<span class="sb-texto">' +
        Slatt.escapar(tab.texto) +
        "</span></a>";
    });
    var salir = barra.filter(function (t) {
      return t.accion === "salir";
    })[0];
    html +=
      '</nav><div class="sb-usuario" id="slatt_usuario"><span>' +
      (esAdmin() ? "Administrador" : "Vendedor") +
      '</span><b class="sb-nombre-usuario">' +
      Slatt.escapar(nombre) +
      "</b></div>" +
      // En el celular "Salir" va arriba a la derecha, así la botonera de abajo
      // queda para lo que se usa todo el día.
      (salir
        ? '<a class="sb-salir-movil" href="javascript:void(0)" data-accion="salir" title="' +
          Slatt.escapar(salir.texto) +
          '" aria-label="' +
          Slatt.escapar(salir.texto) +
          '">' +
          icono(salir) +
          "</a>"
        : "");
    div.innerHTML = html;
    document.body.appendChild(div);
    ponerCambioDeLocal(div, local);

    // La barra queda fija arriba: la página deja lugar según lo que mida
    // (con la ventana angosta las pestañas bajan a otra línea).
    function medir() {
      document.body.style.setProperty(
        "--sl-alto-barra",
        div.offsetHeight + "px",
      );
      // En el celular las pestañas son una botonera fija abajo: la página deja
      // ese lugar al final para que no tape nada.
      var nav = div.querySelector(".sb-pestanas");
      var abajo =
        nav && getComputedStyle(nav).position === "fixed" ? nav.offsetHeight : 0;
      document.body.style.setProperty("--sl-alto-botonera", abajo + "px");
    }
    medir();
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(medir);
      ro.observe(div);
      ro.observe(div.querySelector(".sb-pestanas"));
    }
    window.addEventListener("resize", medir);

    div.addEventListener("click", function (e) {
      var a = e.target.closest("[data-accion]");
      if (!a) return;
      e.preventDefault();
      if (a.getAttribute("data-accion") === "salir") {
        var salir = document.getElementById("logout");
        if (salir) salir.click();
      }
    });

    // La pestaña "Plata" del celular no compite con la de la PC: se busca entre
    // las demás y, si la pantalla es la suya, se marca también (celular.css deja
    // resaltada solo esa).
    var deLaPc = barra.filter(function (t) {
      return !t.solo_celular;
    });
    function marcar() {
      var h = hashActual();
      var tab = pestanaDe(deLaPc, h);
      if (!tab) return; // pantalla sin pestaña: queda marcada la anterior
      $("#slatt_barra .sb-pestana").removeClass("activa");
      $('#slatt_barra .sb-pestana[data-pestana="' + tab.id + '"]').addClass(
        "activa",
      );
      barra.forEach(function (t) {
        if (t.solo_celular && (h === t.ir || h.indexOf(t.ir + "/") === 0)) {
          $('#slatt_barra .sb-pestana[data-pestana="' + t.id + '"]').addClass(
            "activa",
          );
        }
      });
    }
    window.addEventListener("hashchange", marcar);
    marcar();
  }

  /* Una página de menú por cada pestaña con botones: PosnicPro.<id>.showDataTablePage */
  /* Con varios comercios: un selector en la barra para pasar a otro (solo para
     el administrador; los empleados no lo ven). Lleva al
     login del otro comercio (si ya tenés sesión ahí, entra directo). */
  function ponerCambioDeLocal(div, local) {
    // Solo el administrador pasa de un local a otro desde adentro.
    if (!esAdmin()) return;
    fetch("/api/slatt/locales", { credentials: "same-origin" })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (r) {
        var lista = (r && r.data) || [];
        if (lista.length < 2) return;
        var sel = document.createElement("select");
        sel.className = "sb-local";
        sel.title = "Cambiar de local";
        lista.forEach(function (l) {
          var o = document.createElement("option");
          o.value = l.actual ? "" : l.url + "/public/login.html";
          o.textContent = l.nombre;
          o.selected = !!l.actual;
          sel.appendChild(o);
        });
        sel.addEventListener("change", function () {
          if (sel.value) window.location.href = sel.value;
        });
        div.insertBefore(sel, document.getElementById("slatt_usuario"));
      })
      .catch(function () {});
  }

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
          '<a class="sm-boton"' +
          (b.solo_jefes ? " data-solo-jefes" : "") +
          ' href="#/' +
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

  /*
   * Colores del local (local.json -> "colores"). Lo que no se indica queda con los
   * de Honey Whale (tema.css). Claves:
   *   barra, sobre_barra        fondo y letras de la barra de arriba
   *   oscuro, oscuro_2          bordes, sombras, encabezados de tablas, botones
   *   sobre_oscuro              letras sobre lo oscuro
   *   acento, acento_fuerte,    resaltados y botón al pasar el mouse
   *   acento_claro, sobre_acento
   *   fondo, borde, texto, enlace
   *   raya_1, raya_2            rayas abajo de la barra
   *   foco                      sombra del campo con el cursor (rgba)
   */
  function ponerColores(colores) {
    if (!colores) return;
    var raiz = document.documentElement.style;
    Object.keys(colores).forEach(function (k) {
      var v = String(colores[k] || "");
      // Solo colores (#hex, rgb/rgba/hsl): nada que pueda cerrar la regla.
      if (!/^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([\d\s.,%]+\))$/i.test(v)) return;
      raiz.setProperty("--sl-" + k.replace(/_/g, "-"), v);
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
      ponerColores(local.colores);
      document.body.classList.add("slatt-simple");
      if (esAdmin()) document.body.classList.add("slatt-jefe");
      armarBarra(local);
      armarMenus(local);
      // El panel de Posnic no se usa: la portada es la que diga el local.
      // Lo marcado "solo_admin" (y la configuración de Posnic) tampoco se abre
      // escribiendo la dirección a mano. Abrir/cerrar caja sí, que es del mostrador.
      var prohibidas = [];
      if (!esAdmin()) {
        (local.barra || []).forEach(function (tab) {
          if (tab.solo_admin) {
            if (tab.ir || tab.botones) prohibidas.push(tab.ir || tab.id);
            (tab.botones || []).forEach(function (b) {
              prohibidas.push(b.ir);
            });
          } else {
            (tab.botones || []).forEach(function (b) {
              if (b.solo_admin) prohibidas.push(b.ir);
            });
          }
        });
        prohibidas.push("settings", "roles", "users");
      }
      var permitidas = ["settings/cashregister"];
      function prohibida(h) {
        var base = h.split("?")[0];
        var ok = permitidas.some(function (d) {
          return base === d || base.indexOf(d + "/") === 0;
        });
        return (
          !ok &&
          prohibidas.some(function (d) {
            return d && (base === d || base.indexOf(d + "/") === 0);
          })
        );
      }
      function portada() {
        var h = hashActual();
        if (!h || h === "dashboard" || prohibida(h)) {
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
