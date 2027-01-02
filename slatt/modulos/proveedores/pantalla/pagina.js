/*
 * Módulo PROVEEDORES (pantalla): #/proveedores  (solo jefes; el servidor también lo exige)
 *
 * Lista de proveedores con lo que se les debe y, en cada uno, sus facturas, sus pagos y
 * cuánto de lo facturado ya se vendió. Cargar una factura suma los artículos al stock.
 */
(function () {
  "use strict";

  var API = "slatt/proveedores";
  var ZONA = "America/Argentina/Buenos_Aires";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  var actual = null; // el proveedor abierto
  var articulos = [];

  function plata(n) {
    var v = Number(n) || 0;
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  /* Igual que el servidor: "1.500.000,50" o "1500000.5". */
  function monto(t) {
    t = String(t || "").replace(/[$\s]/g, "");
    if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    return parseFloat(t) || 0;
  }
  function hoy() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function dia(d) {
    return d.split("-").reverse().join("/");
  }
  function unidades(n) {
    return n + (n === 1 ? " máquina" : " máquinas");
  }
  function sinTildes(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  }
  function aviso(id, texto) {
    $id(id).hidden = !texto;
    $id(id).textContent = texto || "";
  }
  function estado(f, texto) {
    var s = f.querySelector(".cv-estado");
    s.className = "cv-estado" + (texto ? " error" : "");
    s.textContent = texto || "";
    f.querySelector("[type=submit]").disabled = false;
  }
  function vista(cual) {
    ["lista", "uno", "factura"].forEach(function (v) {
      $id("pv_" + v + "_vista").hidden = v !== cual;
    });
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------ lista */
  function verLista() {
    actual = null;
    vista("lista");
    aviso("pv_lista_aviso", "Cargando…");
    Slatt.api("GET", API)
      .then(function (r) {
        aviso("pv_lista_aviso", r.proveedores.length ? "" : "Todavía no hay proveedores.");
        $id("pv_total").textContent = plata(r.total);
        $id("pv_lista").innerHTML = r.proveedores
          .map(function (p) {
            var debe = p.deuda > 0.005;
            return (
              '<button type="button" class="cc-fila' + (debe ? " cc-debe" : "") + '" data-pv-abrir="' + E(p.id) + '">' +
              '<span class="cc-fila-nombre">' + E(p.nombre) + "</span>" +
              '<span class="cc-fila-saldo">' + (debe ? "Le debés " + plata(p.deuda) : p.deuda < -0.005 ? "A favor tuyo " + plata(-p.deuda) : "Al día") + "</span>" +
              (debe ? '<span class="cc-fila-ultimo">De lo ya vendido te falta pagarle ' + plata(p.toca_pagar) + "</span>" : "") +
              "</button>"
            );
          })
          .join("");
      })
      .catch(function (e) {
        aviso("pv_lista_aviso", "No se pudieron traer los proveedores: " + e.message);
      });
  }
  $id("pv_lista").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pv-abrir]");
    if (b) abrir(b.dataset.pvAbrir);
  });
  $id("pv_volver").addEventListener("click", verLista);

  /* ---------------------------------------------------- un proveedor */
  function abrir(id) {
    vista("uno");
    ["pv_nombre", "pv_tel", "pv_numeros", "pv_movimientos"].forEach(function (x) {
      $id(x).textContent = "";
    });
    aviso("pv_uno_aviso", "Cargando…");
    Slatt.api("GET", API + "/" + encodeURIComponent(id))
      .then(function (p) {
        actual = p;
        aviso("pv_uno_aviso", "");
        pintar();
      })
      .catch(function (e) {
        aviso("pv_uno_aviso", "No se pudo abrir: " + e.message);
      });
  }
  function numero(titulo, valor, detalle, clase) {
    return '<div class="cv-numero ' + (clase || "") + '"><span>' + titulo + "</span><b>" + plata(valor) + "</b><small>" + detalle + "</small></div>";
  }
  function pintar() {
    var p = actual;
    $id("pv_nombre").textContent = p.nombre;
    $id("pv_tel").textContent = p.telefono ? "Tel. " + p.telefono : "";
    $id("pv_numeros").innerHTML =
      (p.deuda < -0.005
        ? numero("Tenés a favor", -p.deuda, "le pagaste más de lo facturado")
        : numero("Le debés en total", p.deuda, plata(p.facturado) + " en facturas − " + plata(p.pagado) + " pagado")) +
      numero("De lo ya vendido, te falta pagar", p.toca_pagar, "vendiste máquinas por " + plata(p.vendido) + " (a su costo)", p.toca_pagar > 0.005 ? "pv-toca" : "") +
      numero("Sigue en stock", p.en_stock, "a su costo de compra");

    var facturas = p.facturas
      .map(function (f) {
        var total = 0;
        var vendidas = 0;
        f.lineas.forEach(function (l) {
          total += l.cantidad;
          vendidas += l.vendidas;
        });
        return (
          '<div class="pv-factura"><div class="pv-factura-cab"><b>Factura ' + E(f.numero) + '</b><span class="cv-gris">' + dia(f.dia) + "</span><b>" + plata(f.total) + "</b></div>" +
          '<div class="pv-barra"><i style="width:' + (total ? (100 * vendidas) / total : 0) + '%"></i></div>' +
          '<div class="pv-factura-info">Vendiste ' + vendidas + " de " + unidades(total) + (vendidas ? " · " + plata(f.vendido) : "") + "</div>" +
          '<details class="cv-detalle"><summary>Ver máquinas</summary><table class="cv-tabla"><thead><tr><th>Máquina</th><th class="cv-monto">Cant.</th><th class="cv-monto">Costo c/u</th><th class="cv-monto">Vendidas</th></tr></thead><tbody>' +
          f.lineas
            .map(function (l) {
              return "<tr><td>" + E(l.nombre) + (l.codigo ? ' <small class="cv-gris">' + E(l.codigo) + "</small>" : "") + '</td><td class="cv-monto">' + l.cantidad + '</td><td class="cv-monto">' + plata(l.costo) + '</td><td class="cv-monto">' + l.vendidas + "</td></tr>";
            })
            .join("") +
          "</tbody></table>" +
          '<div class="pv-factura-info">' + (f.ya_en_stock ? "Ya estaban en el stock. " : "Se sumaron al stock. ") + (f.usuario ? "La cargó " + E(f.usuario) + "." : "") + "</div>" +
          '<button type="button" class="btn btn-link pv-borrar" data-pv-borrar="factura" data-id="' + E(f.id) + '">Borrar factura</button></details></div>'
        );
      })
      .join("");
    var pagos = p.pagos
      .map(function (x) {
        return (
          "<tr><td>" + dia(x.dia) + "</td><td>" + E(x.medio) + (x.caja ? " · salió de " + E(x.caja) : "") + (x.detalle ? '<div class="cc-detalle">' + E(x.detalle) + "</div>" : "") +
          (x.usuario ? '<div class="cv-gris"><small>' + E(x.usuario) + "</small></div>" : "") + '</td><td class="cv-monto"><b>' + plata(x.monto) + '</b><br><button type="button" class="btn btn-link pv-borrar" data-pv-borrar="pago" data-id="' + E(x.id) + '">Borrar</button></td></tr>'
        );
      })
      .join("");
    $id("pv_movimientos").innerHTML =
      '<div class="cv-subtitulo">Facturas</div>' +
      (facturas || '<div class="cv-vacio">Sin facturas. Tocá <b>+ Cargar factura</b>.</div>') +
      '<div class="cv-subtitulo">Pagos</div>' +
      (pagos ? '<table class="cv-tabla"><thead><tr><th>Fecha</th><th>Cómo</th><th class="cv-monto">Pagaste</th></tr></thead><tbody>' + pagos + "</tbody></table>" : '<div class="cv-vacio">Sin pagos todavía.</div>');
  }
  $id("pv_movimientos").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pv-borrar]");
    if (!b || !actual) return;
    if (b.dataset.seguro !== "1") {
      // Segundo toque para confirmar (sin ventanas del navegador).
      b.dataset.seguro = "1";
      b.textContent = "¿Seguro? Tocá de nuevo";
      return;
    }
    b.disabled = true;
    var datos = {};
    datos[b.dataset.pvBorrar] = b.dataset.id;
    Slatt.api("POST", API + "/" + actual.id + "/borrar", datos)
      .then(function () {
        Slatt.aviso("success", "Borrado.");
        abrir(actual.id);
      })
      .catch(function (err) {
        b.disabled = false;
        Slatt.aviso("error", err.message);
      });
  });

  /* ------------------------------------------------- cargar factura */
  var formF = $id("pv_factura_vista");

  function textoArticulo(a) {
    return a.nombre + (a.codigo ? " (" + a.codigo + ")" : "");
  }
  function buscarArticulo(texto) {
    var t = sinTildes(texto);
    if (!t) return null;
    return (
      articulos.find(function (a) {
        return sinTildes(textoArticulo(a)) === t;
      }) ||
      articulos.find(function (a) {
        return sinTildes(a.nombre) === t || sinTildes(a.codigo) === t;
      }) ||
      null
    );
  }
  function agregarLinea() {
    var categorias = (Slatt.local && Slatt.local.categorias) || [];
    var d = document.createElement("div");
    d.className = "pv-linea";
    d.innerHTML =
      '<div class="pv-campos">' +
      '<label>Máquina<input type="text" class="form-control" data-c="articulo" list="pv_articulos" placeholder="Nombre o código" required /></label>' +
      '<label>Cantidad<input type="number" class="form-control" data-c="cantidad" min="1" step="1" inputmode="numeric" required /></label>' +
      '<label>Costo por unidad<input type="text" class="form-control" data-c="costo" inputmode="decimal" required /></label>' +
      '<div class="pv-sub" data-c="sub"></div>' +
      '<button type="button" class="pv-quitar" title="Quitar" aria-label="Quitar">×</button></div>' +
      '<div class="pv-pista" data-c="pista"></div>' +
      '<div class="pv-nuevo" hidden><p>No está en el ABM: se crea al guardar la factura.</p>' +
      '<label>Precio de venta<input type="text" class="form-control" data-c="precio" inputmode="decimal" /></label>' +
      '<label>Categoría<select class="form-control" data-c="categoria">' +
      categorias
        .map(function (c) {
          return '<option value="' + E(c) + '">' + E(c) + "</option>";
        })
        .join("") +
      "</select></label></div>";
    $id("pv_lineas").appendChild(d);
    return d;
  }
  function campo(linea, c) {
    return linea.querySelector('[data-c="' + c + '"]');
  }
  function lineas() {
    return [].slice.call($id("pv_lineas").children);
  }
  function revisarArticulo(l) {
    var texto = campo(l, "articulo").value.trim();
    var a = buscarArticulo(texto);
    l.querySelector(".pv-nuevo").hidden = !texto || !!a;
    campo(l, "precio").required = !!texto && !a;
    campo(l, "pista").textContent = a ? "Hay " + a.stock + " en stock · costo actual " + plata(a.costo) : "";
  }
  function totales() {
    var total = 0;
    lineas().forEach(function (l) {
      var s = (parseInt(campo(l, "cantidad").value, 10) || 0) * monto(campo(l, "costo").value);
      campo(l, "sub").textContent = s ? plata(s) : "";
      total += s;
    });
    $id("pv_factura_total").textContent = plata(total);
  }
  $id("pv_factura_boton").addEventListener("click", function () {
    if (!actual) return;
    formF.reset();
    estado(formF, "");
    $id("pv_factura_titulo").textContent = "Cargar factura de " + actual.nombre;
    formF.elements.fecha.value = formF.elements.fecha.max = hoy();
    $id("pv_lineas").innerHTML = "";
    agregarLinea();
    totales();
    vista("factura");
    Slatt.api("GET", API + "/articulos")
      .then(function (r) {
        articulos = r.articulos;
        $id("pv_articulos").innerHTML = articulos
          .map(function (a) {
            return '<option value="' + E(textoArticulo(a)) + '"></option>';
          })
          .join("");
        lineas().forEach(revisarArticulo);
      })
      .catch(function (e) {
        estado(formF, "No pude traer los artículos: " + e.message);
      });
  });
  $id("pv_mas").addEventListener("click", function () {
    campo(agregarLinea(), "articulo").focus();
  });
  $id("pv_lineas").addEventListener("input", function (e) {
    if (e.target.dataset.c === "articulo") revisarArticulo(e.target.closest(".pv-linea"));
    totales();
  });
  $id("pv_lineas").addEventListener("click", function (e) {
    var b = e.target.closest(".pv-quitar");
    if (!b) return;
    b.closest(".pv-linea").remove();
    if (!lineas().length) agregarLinea();
    totales();
  });
  formF.addEventListener("click", function (e) {
    if (e.target.closest("[data-pv-salir]")) abrir(actual.id);
  });
  formF.addEventListener("submit", function (e) {
    e.preventDefault();
    formF.querySelector("[type=submit]").disabled = true;
    var enStock = formF.elements.ya_en_stock.checked;
    Slatt.api("POST", API + "/" + actual.id + "/factura", {
      numero: formF.elements.numero.value,
      fecha: formF.elements.fecha.value,
      ya_en_stock: enStock,
      lineas: lineas().map(function (l) {
        var a = buscarArticulo(campo(l, "articulo").value);
        var x = { cantidad: Number(campo(l, "cantidad").value), costo: campo(l, "costo").value };
        if (a) x.id = a.id;
        else x.nuevo = { nombre: campo(l, "articulo").value.trim(), precio: campo(l, "precio").value, categoria: campo(l, "categoria").value };
        return x;
      }),
    })
      .then(function (r) {
        Slatt.aviso("success", "Factura de " + plata(r.total) + " cargada." + (enStock ? "" : " Se sumaron " + unidades(r.unidades) + " al stock."));
        abrir(actual.id);
      })
      .catch(function (err) {
        estado(formF, err.message);
      });
  });

  /* --------------------------------------------------------- ventanas */
  function ventana(id) {
    var f = $id(id).querySelector("form");
    f.reset();
    estado(f, "");
    $id(id).hidden = false;
    setTimeout(function () {
      f.querySelector("input").focus();
    }, 50);
    return f;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pv-cerrar]");
    if (b) b.closest(".cv-fondo").hidden = true;
  });
  function alEnviar(id, url, datos, listo) {
    $id(id).querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = this;
      f.querySelector("[type=submit]").disabled = true;
      Slatt.api("POST", url(), datos(f.elements))
        .then(function (r) {
          $id(id).hidden = true;
          listo(r);
        })
        .catch(function (err) {
          estado(f, err.message);
        });
    });
  }

  $id("pv_nuevo").addEventListener("click", function () {
    ventana("pv_nuevo_ventana");
  });
  alEnviar(
    "pv_nuevo_ventana",
    function () {
      return API;
    },
    function (c) {
      return { nombre: c.nombre.value, telefono: c.telefono.value };
    },
    function (r) {
      abrir(r.id);
    },
  );

  /* De la caja de hoy solo puede salir efectivo pagado hoy. */
  function revisarCaja() {
    var c = $id("pv_pago_ventana").querySelector("form").elements;
    var puede = /efectivo/i.test(c.medio.value) && c.fecha.value === hoy();
    $id("pv_pago_caja").style.display = puede ? "" : "none";
    if (!puede) c.de_la_caja.checked = false;
  }
  $id("pv_pago_boton").addEventListener("click", function () {
    if (!actual) return;
    var f = ventana("pv_pago_ventana");
    var formas = (Slatt.local && Slatt.local.formas_de_pago) || [];
    if (!formas.length) formas = ["Efectivo", "Transferencia", "MercadoPago", "Débito", "Crédito"];
    f.elements.medio.innerHTML = formas
      .map(function (m) {
        return '<option value="' + E(m) + '">' + E(m) + "</option>";
      })
      .join("");
    f.elements.fecha.value = f.elements.fecha.max = hoy();
    $id("pv_pago_quien").textContent = actual.nombre + " · le debés " + plata(Math.max(0, actual.deuda));
    revisarCaja();
  });
  $id("pv_pago_ventana").addEventListener("change", revisarCaja);
  alEnviar(
    "pv_pago_ventana",
    function () {
      return API + "/" + actual.id + "/pago";
    },
    function (c) {
      return { monto: c.monto.value, medio: c.medio.value, fecha: c.fecha.value, detalle: c.detalle.value, de_la_caja: c.de_la_caja.checked };
    },
    function (r) {
      Slatt.aviso("success", "Pago de " + plata(r.monto) + " anotado" + (r.caja ? " (salió de " + r.caja + ")" : "") + ".");
      abrir(actual.id);
    },
  );

  /* ------------------------------------------------------------ página */
  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.proveedores = {
    showDataTablePage: function () {
      if (Slatt.local && Slatt.local.zona_horaria) ZONA = Slatt.local.zona_horaria;
      Slatt.mostrarPagina("proveedores", "view_proveedores_page");
      document.title = "Proveedores - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      verLista();
    },
  };
})();
