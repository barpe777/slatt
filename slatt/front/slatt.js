/*
 * SLATT - cargador del navegador.
 *
 * Corre dentro del panel de Posnic (dashboard.html) y:
 *   1. pide la configuración del local activo (/api/slatt/local)
 *   2. oculta del menú todo lo que ese local no usa (local.json -> menu_ocultar)
 *   3. pone el nombre y el logo del local
 *   4. carga los módulos propios del local (slatt/modulos/<nombre>/pantalla)
 *
 * Un módulo se registra con:
 *   Slatt.registrarModulo({ nombre, menu: { texto, icono, despuesDe }, ... })
 * y define PosnicPro[nombre] con showDataTablePage / showAdd / showEdit / showDetails
 * para que las rutas #/<nombre>, #/<nombre>/new, #/<nombre>/<id>/edit funcionen.
 */
(function () {
  "use strict";

  var Slatt = (window.Slatt = {
    local: null,
    _listo: [],
    alListo: function (fn) {
      if (Slatt.local) {
        fn(Slatt.local);
      } else {
        Slatt._listo.push(fn);
      }
    },

    /* Llama al API por el mismo camino que Posnic (sesión, CSRF, token de escritorio).
           url sin /api adelante: 'slatt/garantias'. Devuelve una promesa con `data`. */
    api: function (metodo, url, datos) {
      return new Promise(function (resolve, reject) {
        // Posnic arma la URL como API_URL + url (API_URL suele ser "/"); Slatt vive en /api/slatt.
        var params = {
          method: metodo,
          url: "api/" + url.replace(/^\/?(api\/)?/, ""),
        };
        if (datos !== undefined) {
          params.data = metodo === "GET" ? datos : JSON.stringify(datos);
        }
        PosnicPro.request(
          params,
          function (j) {
            if (j && j.type === "error") {
              reject(new Error(j.message || "Error"));
              return;
            }
            resolve(j ? j.data : null);
          },
          function (xhr) {
            var j = {};
            try {
              j = JSON.parse(xhr.responseText);
            } catch (e) {
              /* sin cuerpo */
            }
            var err = new Error(j.message || "Error " + xhr.status);
            err.status = xhr.status;
            reject(err);
          },
        );
      });
    },

    aviso: function (tipo, texto) {
      if (window.PosnicPro && PosnicPro.alert) {
        PosnicPro.alert(tipo, texto);
      } else {
        alert(texto);
      }
    },

    escapar: function (s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return {
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[c];
      });
    },

    fecha: function (iso) {
      if (!iso) {
        return "";
      }
      var p = String(iso).slice(0, 10).split("-");
      return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : iso;
    },

    /* Agrega una entrada al menú lateral (pestaña Inicio, debajo de "Historial de ventas"). */
    agregarAlMenu: function (o) {
      if (document.getElementById("slatt_menu_" + o.nombre)) {
        return;
      }
      var li = document.createElement("li");
      li.id = "slatt_menu_" + o.nombre;
      li.innerHTML =
        '<a href="#/' +
        o.nombre +
        '" id="view_' +
        o.nombre +
        '_page">' +
        '<i class="feather icon-' +
        (o.icono || "file") +
        '" style="width:22px;margin-right:10px;font-size:17px;"></i>' +
        "<span>" +
        Slatt.escapar(o.texto) +
        "</span></a>";
      var ancla = document.getElementById(o.despuesDe || "view_sales_page");
      var liAncla = ancla && ancla.closest("li");
      if (liAncla && liAncla.parentNode) {
        liAncla.parentNode.insertBefore(li, liAncla.nextSibling);
      } else {
        var menu = document.querySelector("#v-pills-dashboard .vertical-menu");
        if (menu) {
          menu.appendChild(li);
        }
      }
    },

    /* Deja la pantalla de Posnic lista para mostrar una página propia. */
    mostrarPagina: function (idPagina, idMenu) {
      if (window.PosnicPro && PosnicPro.HideSideBarModal) {
        PosnicPro.HideSideBarModal();
      }
      $(".page_loader,#osk-container").hide();
      $(".nav-link-active,.tab-pane-active,.dropdown-item").removeClass(
        "active",
      );
      $(".vertical-menu li a").removeClass("active");
      $("#v-pills-dashboard-tab").addClass("active");
      $("#v-pills-dashboard").addClass("show active");
      if (idMenu) {
        $("#" + idMenu).addClass("active");
      }
      $(".page-title-box").show();
      $(".dashboard_img_menu").hide();
      $("#" + idPagina).show();
    },

    /* El rayito de "Venta rápida" de Posnic (monto y listo), para que un módulo lo ponga
       en su propia caja de la venta. Si al usuario le sacaron el permiso, no se muestra. */
    botonVentaRapida: function () {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "btn slatt-rapida";
      b.title = "Venta rápida: cargás solo el monto";
      b.innerHTML = '<i class="feather icon-zap"></i><span>Venta rápida</span>';
      b.addEventListener("click", function () {
        if (window.PosnicPro && PosnicPro.sales && PosnicPro.sales.quickSale) {
          PosnicPro.sales.quickSale.open();
          // El título de esa ventana viene fijo en inglés ("Quick sale").
          $("#quick_sale_modal .modal-title").html('<i class="feather icon-zap mr-2"></i>Venta rápida');
        }
      });
      var pos = window.PosnicPro && PosnicPro.userACL && PosnicPro.userACL.pos;
      if (pos && typeof pos === "object" && pos.quick_sale === false) {
        b.style.display = "none";
      }
      return b;
    },

    registrarModulo: function (m) {
      Slatt.agregarAlMenu({
        nombre: m.nombre,
        texto: m.menu.texto,
        icono: m.menu.icono,
        despuesDe: m.menu.despuesDe,
      });
    },
  });

  function ocultarMenu(local) {
    var reglas = [];
    (local.menu_ocultar || []).forEach(function (h) {
      var sel = 'a[href="#/' + h.replace(/"/g, "") + '"]';
      reglas.push(".vertical-menu li:has(> " + sel + ")");
      reglas.push(".vertical-menu " + sel);
    });
    (local.pestanas_ocultar || []).forEach(function (p) {
      reglas.push("#v-pills-" + p + "-tab");
    });
    // Tarjetas de Configuración → Funciones que Slatt no usa (restaurante, India, nube de Posnic).
    (local.funciones_ocultar || []).forEach(function (id) {
      reglas.push(".module-card:has(#" + id.replace(/[^\w-]/g, "") + ")");
    });
    // Marca y textos de Posnic que no aplican.
    reglas.push("[data-ask-entry]", "#billing_outlets_open");
    // "Envíos pendientes": aviso de ventas que la caja no pudo confirmar. Slatt corre
    // en línea contra el servidor, así que no se muestra.
    reglas.push("#desktop-pending-orders");
    // Abrir/cerrar caja: el contador de billetes (denominaciones) viene con billetes
    // de otras monedas y no se usa.
    reglas.push(
      ".card:has(#register_render_amount)",
      "#infobar-settings-sidebar-denom",
    );
    // "Cajas que pueden imprimir facturas": es para los celulares de los mozos (restaurante).
    reglas.push("#print_tills_row");
    // Pie con la versión y "Acerca de Slatt": no se muestra (pedido del dueño). El aviso
    // de licencia sigue en la ventana "Acerca de", que se abre entrando a #/acerca.
    reglas.push(".posnic-app-footer");
    var css = reglas.join(",\n") + " { display: none !important; }";
    var st = document.createElement("style");
    st.id = "slatt_ocultar";
    st.textContent = css;
    document.head.appendChild(st);

    // Si alguien entra por URL a una página oculta, vuelve a la venta.
    var ocultas = (local.menu_ocultar || []).map(function (h) {
      return h.toLowerCase();
    });
    function revisar() {
      var h = (location.hash || "").replace(/^#\/?/, "").toLowerCase();
      var base = h.split("/")[0];
      if (ocultas.indexOf(h) !== -1 || ocultas.indexOf(base) !== -1) {
        location.hash = "#/sales/new";
      }
    }
    window.addEventListener("hashchange", revisar);
    revisar();
  }

  function marca(local) {
    // Posnic re-escribe estos textos al traducir: se vuelven a poner cada vez que cambian.
    function aplicar() {
      var titulo =
        local.nombre_corto === "Slatt" ? "Slatt" : local.nombre_corto + " - Slatt";
      if (document.title !== titulo) document.title = titulo;
      $(".logobar .title_h2").each(function () {
        if (this.textContent.trim() !== local.nombre_corto) {
          this.textContent = local.nombre_corto;
        }
      });
      if (local.logo) {
        $('img[src*="posnic-logo"], img[src*="slatt-icono"], .logobar img')
          .not('[src="' + local.logo + '"]')
          .attr("src", local.logo)
          .css({ "object-fit": "contain" });
      }
    }
    aplicar();
    var titulo = document.querySelector(".logobar .title_h2");
    if (titulo && window.MutationObserver) {
      new MutationObserver(aplicar).observe(titulo, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
    setTimeout(aplicar, 1500);
    setTimeout(aplicar, 4000);
  }

  function cargarModulo(nombre) {
    var base = "/slatt/modulos/" + nombre + "/";
    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = base + "pagina.css";
    document.head.appendChild(css);
    return fetch(base + "pagina.html", { credentials: "same-origin" })
      .then(function (r) {
        return r.ok ? r.text() : "";
      })
      .then(function (html) {
        var cont = document.getElementById("units");
        var padre = cont
          ? cont.parentNode
          : document.querySelector(".rightbar") || document.body;
        var div = document.createElement("div");
        div.innerHTML = html;
        while (div.firstChild) {
          padre.appendChild(div.firstChild);
        }
        return new Promise(function (resolve) {
          var s = document.createElement("script");
          s.src = base + "pagina.js";
          s.onload = resolve;
          s.onerror = function () {
            console.error("[slatt] no cargó " + s.src);
            resolve();
          };
          document.body.appendChild(s);
        });
      });
  }

  function cargarScript(src) {
    return new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = function () {
        console.error("[slatt] no cargó " + src);
        resolve();
      };
      document.body.appendChild(s);
    });
  }

  /* Tema visual del local (local.json -> "tema"). Sin tema, queda el panel de Posnic. */
  function cargarTema(local) {
    if (!local.tema) {
      return Promise.resolve();
    }
    var base = "/slatt/front/";
    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = base + "tema.css"; // por ahora hay un solo tema: "simple"
    document.head.appendChild(css);
    // Celular: barra compacta, botonera abajo y pantallas de una columna
    // (solo cambia algo con la pantalla angosta; en la PC no hace nada).
    var cel = document.createElement("link");
    cel.rel = "stylesheet";
    cel.href = base + "celular.css";
    document.head.appendChild(cel);
    return new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = base + "tema.js";
      s.onload = function () {
        Slatt.tema.iniciar(local);
        cargarScript(base + "celular.js").then(function () {
          if (Slatt.celular) Slatt.celular.iniciar(local);
        });
        resolve();
      };
      s.onerror = function () {
        console.error("[slatt] no cargó el tema");
        resolve();
      };
      document.body.appendChild(s);
    });
  }

  /*
   * Ajustes de comportamiento que valen para todos los comercios.
   *
   * 1. Sin atajos de teclado para moverse: Posnic tiene letras sueltas (w, s, a, c...)
   *    y Ctrl+número que cambian de pantalla. En el mostrador se tocan sin querer y el
   *    sistema "se mueve solo". Las teclas F (F2, F4, F8, F9) de la venta siguen
   *    andando porque no son de Mousetrap y no escriben nada.
   * 2. La venta terminada no se cierra sola: el cartel de "venta completada" queda
   *    hasta que tocan "Nueva venta" o "Cerrar".
   */
  function ajustesComunes() {
    if (window.Mousetrap) {
      Mousetrap.reset(); // saca los atajos ya puestos
      Mousetrap.stopCallback = function () {
        return true; // y frena cualquiera que se agregue después
      };
    }
    var timer =
      window.PosnicPro && PosnicPro.sales && PosnicPro.sales.saleDoneTimer;
    if (timer && !timer._slatt) {
      timer.start = function () {
        timer.stop();
      };
      timer._slatt = true;
    }
  }

  /*
   * La lista de artículos de la venta: Posnic le da un alto fijo (alto de la ventana
   * menos 270 px) sin contar las cajas que Slatt pone arriba (cliente, artículo, código).
   * Así la página quedaba más alta que la pantalla y se podía bajar a un espacio vacío.
   * Acá el alto se calcula para que la lista termine justo al pie de la pantalla.
   * En el celular la lista va con la página (celular.css) y no se toca.
   */
  function altoListaVenta() {
    if (!/^#\/sales\/new/.test(location.hash) || window.innerWidth <= 767) return;
    $("#sales_new_productList:visible, #sales_new_categoryList:visible").each(function () {
      var arriba = this.getBoundingClientRect().top + window.pageYOffset;
      var alto = Math.max(160, Math.floor(window.innerHeight - arriba - 60));
      if (Math.abs($(this).outerHeight() - alto) > 2) {
        $(this).css({ height: alto, "max-height": alto, overflow: "auto" });
      }
    });
  }
  setInterval(altoListaVenta, 600);
  window.addEventListener("resize", function () {
    setTimeout(altoListaVenta, 0);
  });

  /* Comercio recién creado o local.json cambiado: al entrar un admin se aplica solo. */
  function aplicarSiFalta(local) {
    if (!local || local.id === "slatt") return;
    Slatt.api("GET", "slatt/aplicar/estado")
      .then(function (e) {
        if (!e || e.al_dia || !e.admin) return;
        return Slatt.api("POST", "slatt/aplicar", {}).then(function () {
          Slatt.aviso(
            "success",
            "Se aplicó la configuración de " + local.nombre_corto + ".",
          );
          // Los ajustes nuevos (funciones, formas de pago) se leen al cargar.
          setTimeout(function () {
            location.reload();
          }, 1500);
        });
      })
      .catch(function (err) {
        console.error("[slatt] no pude aplicar la configuración", err);
      });
  }

  /* La página arranca oculta (precarga.css) hasta que Slatt terminó de armarla. */
  function mostrar() {
    document.documentElement.classList.add("slatt-listo");
  }

  /* #/acerca abre la ventana "Acerca de Slatt" (versión y aviso de licencia AGPL),
     ya que el link del pie no se muestra. */
  function abrirAcercaSiPide() {
    if (!/^#\/?acerca$/i.test(location.hash || "")) return;
    if (window.jQuery && jQuery("#posnic_about_dialog").length) {
      jQuery("#posnic_about_dialog").modal("show");
    }
    location.hash = "#/" + ((Slatt.local && Slatt.local.inicio) || "sales/new");
  }
  window.addEventListener("hashchange", abrirAcercaSiPide);

  function iniciar() {
    ajustesComunes();
    // Posnic arma algunas partes después de cargar: se vuelve a aplicar por las dudas.
    setTimeout(ajustesComunes, 2000);
    setTimeout(ajustesComunes, 8000);
    fetch("/api/slatt/local", { credentials: "same-origin" })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        var local = j && j.data;
        if (!local) {
          mostrar();
          return;
        }
        Slatt.local = local;
        ocultarMenu(local);
        marca(local);
        return cargarScript("/slatt/front/traducir.js")
          .then(function () {
            if (Slatt.traducir) Slatt.traducir.iniciar(local);
            return cargarTema(local);
          })
          .then(function () {
            // Con la barra de Slatt armada ya se puede mostrar (los módulos siguen cargando).
            setTimeout(mostrar, 100);
          })
          .then(function () {
            return Promise.all((local.modulos || []).map(cargarModulo));
          })
          .then(function () {
            aplicarSiFalta(local);
            Slatt._listo.splice(0).forEach(function (fn) {
              fn(local);
            });
            if (Slatt.tema && Slatt.tema.terminar) {
              Slatt.tema.terminar(local);
            }
            // Si la página se abrió directo en una ruta de un módulo, volver a rutear.
            var h = (location.hash || "").replace(/^#\/?/, "");
            var propias = (local.modulos || []).concat(
              Slatt.tema ? Slatt.tema.rutas(local) : [],
            );
            if (
              h &&
              propias.indexOf(h.split("/")[0]) !== -1 &&
              window.hasher &&
              window.crossroads
            ) {
              if (crossroads.resetState) {
                crossroads.resetState();
              }
              crossroads.parse(h);
            }
            // Un instante para que la pantalla de Slatt termine de dibujarse.
            setTimeout(mostrar, 150);
            setTimeout(abrirAcercaSiPide, 300);
          });
      })
      .catch(function (e) {
        mostrar();
        console.error("[slatt] no pude cargar el local", e);
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
