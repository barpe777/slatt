/*
 * Módulo CARGA POR CÓDIGO (pantalla).
 *
 * Para locales que anotan las ventas en una hoja y después las pasan al sistema
 * (muchos productos chicos: fundas, accesorios). En "Nueva venta", en lugar de la
 * grilla de artículos, pone un campo grande:
 *
 *   - escribís el código (o el nombre) y apretás Enter
 *   - el producto se suma a la venta; si ya estaba, se le suma 1 a la cantidad
 *   - el campo queda vacío y con el cursor, listo para el siguiente
 *
 * Si el texto coincide con varios productos aparece la lista para elegir (con el
 * mouse o con las flechas + Enter, dentro del mismo campo). No agrega atajos de
 * teclado globales: todo pasa solo mientras el cursor está en el campo.
 *
 * Se activa poniendo "carga_por_codigo" en los módulos del local.json.
 * Para agregar usa el mismo camino que el lector de códigos de Posnic
 * (PosnicPro.sales.addScannedItem): mismo control de stock, mismo precio.
 */
(function () {
  "use strict";

  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };

  /* ---------- armar la caja ---------- */
  function ponerCaja() {
    var venta = $id("sales_new");
    var columna = $id("items_view_hide");
    if (!venta || !columna) return;
    venta.classList.add("cc-activo");
    if (columna.querySelector(".cc-caja")) return;
    var caja = document.createElement("div");
    caja.className = "cc-caja";
    caja.innerHTML =
      '<div class="cc-titulo">Código</div>' +
      '<div class="cc-ayuda">Escribí el código o el nombre y apretá Enter. Si ya está en la venta, se suma 1.</div>' +
      '<div class="cc-envolver">' +
      '<input type="text" id="cc_codigo" autocomplete="off" spellcheck="false" aria-label="Código o nombre del producto">' +
      '<div class="cc-opciones" id="cc_opciones" hidden></div>' +
      "</div>" +
      '<div class="cc-estado" id="cc_estado" role="status"></div>';
    var rapida = document.createElement("div");
    rapida.className = "cc-rapida";
    rapida.appendChild(Slatt.botonVentaRapida());
    caja.appendChild(rapida);
    columna.insertBefore(caja, columna.firstChild);
    enfocar();
  }

  /* El cursor vuelve al campo, salvo que estén en otro campo o en una ventana. */
  function enfocar(forzar) {
    var input = $id("cc_codigo");
    if (!input || !$(input).is(":visible")) return;
    if ($(".modal.show:visible, .swal-overlay--show-modal:visible, .swal2-container:visible").length) return;
    if ($("#infobar-settings-sidebar-tender-details").hasClass("sidebarview")) return;
    var a = document.activeElement;
    var libre = !a || a === document.body || a === input || a.id === "sales_new_item_name";
    if (forzar || libre) input.focus();
  }

  function estado(tipo, html) {
    var e = $id("cc_estado");
    if (!e) return;
    e.className = "cc-estado" + (tipo ? " cc-" + tipo : "");
    e.innerHTML = html || "";
  }

  /* ---------- buscar ---------- */
  var normal = function (s) {
    return String(s == null ? "" : s).trim().toLowerCase();
  };

  // Lo escrito coincide exacto con algún código (o con el nombre completo).
  function exactos(lista, q) {
    var n = normal(q);
    var porCodigo = lista.filter(function (it) {
      return [it.itemid, it.barcode_id, it.short_code, it.item_code, it.plu_code]
        .concat(it.barcodes || [])
        .some(function (c) {
          return c && normal(c) === n;
        });
    });
    if (porCodigo.length) return porCodigo;
    return lista.filter(function (it) {
      return normal(it.item_name) === n;
    });
  }

  function buscar(q) {
    return new Promise(function (resolve, reject) {
      PosnicPro.get(
        {
          url: "items/getOnlineItemsAjaxList",
          data: "query=" + encodeURIComponent(q) + "&limit=20",
        },
        function (r) {
          resolve((r && r.suggestions) || []);
        },
        function () {
          reject(new Error("No pude buscar el producto. Probá de nuevo."));
        },
      );
    });
  }

  /* ---------- agregar ---------- */
  function idDe(it) {
    return it.item_id || it.id || (it._id && it._id.$oid) || "";
  }
  function cantidadEnVenta(id) {
    var v = parseFloat($("#touchsale_item_qty" + id).val());
    return isNaN(v) ? 0 : v;
  }
  function precio(it) {
    var p = Number(it.selling_price) || 0;
    if (it.tax_type === "exclusive") p *= 1 + (Number(it.tax) || 0) / 100;
    return (PosnicPro.local.get("currencySign") || "$") + " " + p.toFixed(2);
  }

  // Devuelve una promesa que se cumple cuando la venta ya muestra el producto.
  function agregar(it) {
    var id = idDe(it);
    var antes = cantidadEnVenta(id);
    PosnicPro.sales.addScannedItem(it);
    return new Promise(function (resolve) {
      var vueltas = 0;
      var t = setInterval(function () {
        vueltas++;
        var ahora = cantidadEnVenta(id);
        if (ahora > antes) {
          clearInterval(t);
          // Con el módulo vender_sin_stock se puede pasar del stock: se avisa.
          var controla = it.track_inventory === true || it.track_inventory === "true";
          var sinStock = controla && ahora > (Number(it.available_quantity) || 0);
          estado(
            sinStock ? "aviso" : "ok",
            "✓ " + E(it.item_name) + " · " + E(precio(it)) +
              (ahora > 1 ? " · ahora son " + E(ahora) : "") +
              (sinStock ? " · <b>Figura sin stock</b>" : ""),
          );
          resolve();
        } else if (vueltas > 20) {
          clearInterval(t);
          // Si Posnic abrió una ventana (unidad, peso, precio del día) la deja terminar.
          if (!$(".modal.show:visible").length) {
            estado("error", "No se agregó " + E(it.item_name) + ". Revisá el stock.");
          } else {
            estado("", "");
          }
          resolve();
        }
      }, 150);
    });
  }

  /* ---------- lista cuando hay varios ---------- */
  var opciones = [];
  var marcado = -1;
  var alElegir = null;

  function mostrarOpciones(q, lista, cuandoElija) {
    opciones = lista;
    marcado = 0;
    alElegir = cuandoElija;
    var caja = $id("cc_opciones");
    caja.innerHTML =
      '<div class="cc-opciones-titulo">Hay ' + lista.length + ' productos con "' + E(q) +
      '". Elegí uno (flechas + Enter, o clic). Esc para saltearlo.</div>' +
      lista
        .map(function (it, i) {
          var cod = it.itemid || it.barcode_id || "";
          return (
            '<button type="button" class="cc-opcion" data-i="' + i + '">' +
            "<span><b>" + E(it.item_name) + "</b>" +
            (cod ? "<br><small>Código " + E(cod) + " · Stock " + E(Number(it.available_quantity) || 0) + "</small>" : "") +
            '</span><span class="cc-precio">' + E(precio(it)) + "</span></button>"
          );
        })
        .join("");
    caja.hidden = false;
    marcar(0);
  }
  function cerrarOpciones(elegido) {
    var cb = alElegir;
    opciones = [];
    marcado = -1;
    alElegir = null;
    var caja = $id("cc_opciones");
    if (caja) {
      caja.hidden = true;
      caja.innerHTML = "";
    }
    if (cb) cb(elegido || null);
  }
  function marcar(i) {
    var botones = document.querySelectorAll("#cc_opciones .cc-opcion");
    if (!botones.length) return;
    marcado = Math.max(0, Math.min(botones.length - 1, i));
    for (var k = 0; k < botones.length; k++) botones[k].classList.toggle("cc-marcado", k === marcado);
    botones[marcado].scrollIntoView({ block: "nearest" });
  }

  /* ---------- fila de lo que van escribiendo ----------
     Se puede escribir el siguiente código sin esperar al anterior: cada Enter
     entra a la fila y se procesa en orden. */
  var fila = [];
  var trabajando = false;

  function siguiente() {
    if (trabajando || !fila.length) return;
    trabajando = true;
    var q = fila.shift();
    var fin = function () {
      trabajando = false;
      enfocar(true);
      siguiente();
    };
    estado("", "Buscando " + E(q) + "…");
    buscar(q)
      .then(function (lista) {
        var exacto = exactos(lista, q);
        if (exacto.length === 1) return agregar(exacto[0]).then(fin);
        if (!exacto.length && lista.length === 1) return agregar(lista[0]).then(fin);
        if (!lista.length) {
          estado("error", 'No hay ningún producto con "' + E(q) + '".');
          return fin();
        }
        estado("", "");
        mostrarOpciones(q, exacto.length ? exacto : lista, function (it) {
          if (it) agregar(it).then(fin);
          else {
            estado("", "Salteado: " + E(q));
            fin();
          }
        });
      })
      .catch(function (err) {
        estado("error", E(err.message));
        fin();
      });
  }

  /* ---------- eventos (solo dentro del campo) ---------- */
  document.addEventListener(
    "keydown",
    function (e) {
      if (!e.target || e.target.id !== "cc_codigo") return;
      if (opciones.length) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          marcar(marcado + 1);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          marcar(marcado - 1);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          cerrarOpciones(opciones[marcado]);
        } else if (e.key === "Escape") {
          e.preventDefault();
          cerrarOpciones(null);
        }
        return;
      }
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      var q = e.target.value.trim();
      if (!q) return;
      e.target.value = "";
      fila.push(q);
      siguiente();
    },
    true,
  );

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#cc_opciones .cc-opcion");
    if (b) {
      cerrarOpciones(opciones[Number(b.getAttribute("data-i"))]);
      return;
    }
    // Clic en el fondo de la caja: el cursor vuelve al campo.
    if (e.target.closest && e.target.closest(".cc-caja") && !e.target.closest("input,button,a")) {
      enfocar(true);
    }
  });

  // Posnic dibuja la venta al entrar y la limpia al terminar cada venta:
  // la caja se pone cuando aparece y el cursor vuelve al campo si quedó suelto.
  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) {
      ponerCaja();
      if (!opciones.length) enfocar();
    }
  }, 700);
})();
