/*
 * Módulo CUENTAS CORRIENTES (pantalla): #/cuentas_corrientes
 *
 * Lista de cuentas con lo que debe cada una, "Nueva cuenta", y en cada cuenta sus
 * movimientos (fecha, qué, debe, pagó, saldo) con "Anotar pago" y "Cargar deuda".
 * Las ventas con cliente que quedan debiendo se suman solas (lo hace el servidor).
 */
(function () {
  "use strict";

  var API = "slatt/cuentas_corrientes";
  var ZONA = "America/Argentina/Buenos_Aires";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  var cuentas = [];
  var filtro = "deben";
  var actual = null; // la cuenta abierta

  function plata(n) {
    var v = Number(n) || 0;
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function hoy() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function formasDePago() {
    var l = (Slatt.local && Slatt.local.formas_de_pago) || [];
    return l.length ? l : ["Efectivo", "Débito", "Crédito", "Transferencia", "MercadoPago"];
  }
  function aviso(id, texto) {
    var a = $id(id);
    a.hidden = !texto;
    a.textContent = texto || "";
  }
  function sinTildes(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  /* ------------------------------------------------------------ lista */
  function cargarLista() {
    aviso("cc_lista_aviso", "Cargando…");
    Slatt.api("GET", API)
      .then(function (r) {
        cuentas = r.cuentas || [];
        $id("cc_total").textContent = plata(r.total_deben);
        aviso("cc_lista_aviso", "");
        pintarLista();
      })
      .catch(function (e) {
        aviso("cc_lista_aviso", "No se pudieron traer las cuentas: " + e.message);
      });
  }
  function pintarLista() {
    var q = sinTildes($id("cc_buscar").value.trim());
    var lista = cuentas.filter(function (c) {
      if (q) return sinTildes(c.nombre + " " + c.telefono).indexOf(q) >= 0;
      return filtro === "todas" || c.saldo > 0.005;
    });
    if (!lista.length) {
      $id("cc_lista").innerHTML =
        '<div class="cv-vacio">' +
        (q ? "No hay cuentas con ese nombre." : filtro === "deben" && cuentas.length ? "Nadie debe plata. Tocá <b>Todas</b> para ver las cuentas al día." : "Todavía no hay cuentas. Tocá <b>+ Nueva cuenta</b>.") +
        "</div>";
      return;
    }
    $id("cc_lista").innerHTML = lista
      .map(function (c) {
        var debe = c.saldo > 0.005;
        var aFavor = c.saldo < -0.005;
        return (
          '<button type="button" class="cc-fila' + (debe ? " cc-debe" : "") + '" data-cc-abrir="' + E(c.id) + '">' +
          '<span class="cc-fila-nombre">' + E(c.nombre) + (c.telefono ? ' <small>' + E(c.telefono) + "</small>" : "") + "</span>" +
          '<span class="cc-fila-saldo">' + (debe ? "Debe " + plata(c.saldo) : aFavor ? "A favor " + plata(-c.saldo) : "Al día") + "</span>" +
          (c.ultimo ? '<span class="cc-fila-ultimo">Último movimiento ' + E(c.ultimo) + "</span>" : "") +
          "</button>"
        );
      })
      .join("");
  }
  $id("cc_buscar").addEventListener("input", pintarLista);
  $id("cc_filtros").addEventListener("click", function (e) {
    var b = e.target.closest("[data-cc-filtro]");
    if (!b) return;
    filtro = b.dataset.ccFiltro;
    [].forEach.call(this.children, function (x) {
      x.classList.toggle("activo", x === b);
    });
    pintarLista();
  });
  $id("cc_lista").addEventListener("click", function (e) {
    var b = e.target.closest("[data-cc-abrir]");
    if (b) abrirCuenta(b.dataset.ccAbrir);
  });

  /* ------------------------------------------------------- una cuenta */
  function verLista() {
    actual = null;
    $id("cc_cuenta_vista").hidden = true;
    $id("cc_lista_vista").hidden = false;
    cargarLista();
  }
  function abrirCuenta(id) {
    $id("cc_lista_vista").hidden = true;
    $id("cc_cuenta_vista").hidden = false;
    $id("cc_nombre").textContent = "";
    $id("cc_tel").textContent = "";
    $id("cc_saldo").textContent = "";
    $id("cc_movimientos").innerHTML = "";
    aviso("cc_cuenta_aviso", "Cargando…");
    window.scrollTo(0, 0);
    Slatt.api("GET", API + "/" + encodeURIComponent(id))
      .then(function (c) {
        actual = c;
        aviso("cc_cuenta_aviso", "");
        pintarCuenta();
      })
      .catch(function (e) {
        aviso("cc_cuenta_aviso", "No se pudo abrir la cuenta: " + e.message);
      });
  }
  var QUE = { compra: "Compra", deuda: "Deuda", pago: "Pago" };
  function pintarCuenta() {
    var c = actual;
    $id("cc_nombre").textContent = c.nombre;
    $id("cc_tel").textContent = c.telefono ? "Tel. " + c.telefono : "";
    var s = $id("cc_saldo");
    s.className = "cc-saldo" + (c.saldo > 0.005 ? " cc-debe" : "");
    s.textContent = c.saldo > 0.005 ? "Debe " + plata(c.saldo) : c.saldo < -0.005 ? "Tiene " + plata(-c.saldo) + " a favor" : "Está al día";
    if (!c.movimientos.length) {
      $id("cc_movimientos").innerHTML = '<div class="cv-vacio">Sin movimientos todavía.</div>';
      return;
    }
    var filas = c.movimientos
      .map(function (m) {
        var pago = m.tipo === "pago";
        var que = QUE[m.tipo] || m.tipo;
        if (pago && m.medio) que += " · " + m.medio;
        return (
          '<tr class="' + (pago ? "cc-pago" : "cc-cargo") + '">' +
          '<td class="cc-fecha">' + E(m.fecha) + "</td>" +
          "<td><b>" + E(que) + "</b>" + (m.detalle ? '<div class="cc-detalle">' + E(m.detalle) + "</div>" : "") +
          (m.usuario ? '<div class="cc-usuario">' + E(m.usuario) + "</div>" : "") + "</td>" +
          '<td class="cv-monto cc-debe-col">' + (pago ? "" : plata(m.monto)) + "</td>" +
          '<td class="cv-monto cc-pago-col">' + (pago ? plata(m.monto) : "") + "</td>" +
          '<td class="cv-monto cc-saldo-col">' + plata(m.saldo) + "</td>" +
          (c.jefe ? '<td class="cc-borrar">' + (m.borrable ? '<button type="button" class="btn btn-link" data-cc-borrar="' + E(m.id) + '" title="Borrar">Borrar</button>' : "") + "</td>" : "") +
          "</tr>"
        );
      })
      .join("");
    $id("cc_movimientos").innerHTML =
      '<table class="cv-tabla cc-tabla"><thead><tr><th>Fecha</th><th>Qué</th><th class="cv-monto">Debe</th><th class="cv-monto">Pagó</th><th class="cv-monto">Saldo</th>' +
      (c.jefe ? "<th></th>" : "") + "</tr></thead><tbody>" + filas + "</tbody></table>";
  }
  $id("cc_volver").addEventListener("click", verLista);
  $id("cc_movimientos").addEventListener("click", function (e) {
    var b = e.target.closest("[data-cc-borrar]");
    if (!b || !actual) return;
    if (b.dataset.seguro !== "1") {
      // Segundo toque para confirmar (sin ventanas del navegador).
      b.dataset.seguro = "1";
      b.textContent = "¿Seguro? Tocá de nuevo";
      return;
    }
    b.disabled = true;
    Slatt.api("POST", API + "/" + actual.id + "/borrar", { mov: b.dataset.ccBorrar })
      .then(function () {
        Slatt.aviso("success", "Movimiento borrado.");
        abrirCuenta(actual.id);
      })
      .catch(function (e) {
        b.disabled = false;
        Slatt.aviso("error", e.message);
      });
  });

  /* ---------------------------------------------------------- ventanas */
  function abrirVentana(id) {
    var v = $id(id);
    var f = v.querySelector("form");
    f.reset();
    f.querySelector(".cv-estado").textContent = "";
    f.querySelector(".cv-estado").className = "cv-estado";
    f.querySelector("[type=submit]").disabled = false;
    [].forEach.call(f.querySelectorAll("[data-cc-quien]"), function (x) {
      x.textContent = actual ? actual.nombre + (actual.saldo > 0.005 ? " · debe " + plata(actual.saldo) : "") : "";
    });
    if (f.elements.fecha) {
      f.elements.fecha.value = hoy();
      f.elements.fecha.max = hoy();
    }
    v.hidden = false;
    setTimeout(function () {
      var primero = f.querySelector("input");
      if (primero) primero.focus();
    }, 50);
    return f;
  }
  function cerrarVentana(f) {
    f.closest(".cv-fondo").hidden = true;
  }
  function fallo(f, texto) {
    var s = f.querySelector(".cv-estado");
    s.className = "cv-estado error";
    s.textContent = texto;
    f.querySelector("[type=submit]").disabled = false;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cc-cerrar]");
    if (b) cerrarVentana(b.closest("form"));
  });

  // Nueva cuenta: se crea también el cliente de Posnic, para poder elegirlo al vender.
  $id("cc_nueva").addEventListener("click", function () {
    abrirVentana("cc_nueva_ventana");
  });
  function crearCliente(nombre, telefono) {
    return new Promise(function (listo) {
      PosnicPro.request(
        { method: "POST", url: "customers", data: JSON.stringify({ name: nombre, phone: telefono }) },
        function (r) {
          var d = r && r.data;
          listo((d && (d._id || d.id || d.insertedId)) || (typeof d === "string" ? d : null));
        },
        function () {
          listo(null);
        },
      );
    });
  }
  $id("cc_nueva_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = this;
    var nombre = f.elements.nombre.value.trim();
    var telefono = f.elements.telefono.value.trim();
    f.querySelector("[type=submit]").disabled = true;
    Slatt.api("POST", API, { nombre: nombre, telefono: telefono })
      .then(function (r) {
        var id = r.id;
        return crearCliente(nombre, telefono)
          .then(function (cliente) {
            if (cliente) return Slatt.api("POST", API + "/" + id + "/cliente", { cliente: String(cliente) }).catch(function () {});
          })
          .then(function () {
            cerrarVentana(f);
            Slatt.aviso("success", "Cuenta de " + nombre + " creada.");
            abrirCuenta(id);
          });
      })
      .catch(function (err) {
        fallo(f, err.message);
      });
  });

  // Anotar pago
  $id("cc_pago_boton").addEventListener("click", function () {
    var f = abrirVentana("cc_pago_ventana");
    f.elements.medio.innerHTML = formasDePago()
      .map(function (m) {
        return '<option value="' + E(m) + '">' + E(m) + "</option>";
      })
      .join("");
    notaFecha(f);
  });
  function notaFecha(f) {
    var otroDia = f.elements.fecha.value && f.elements.fecha.value !== hoy();
    f.querySelector("[data-cc-nota-fecha]").textContent = otroDia
      ? "Es de otro día: queda anotado en la cuenta pero no entra en la caja de hoy."
      : "Entra en la caja abierta de hoy.";
  }
  $id("cc_pago_form").elements.fecha.addEventListener("change", function () {
    notaFecha(this.form);
  });
  $id("cc_pago_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = this;
    f.querySelector("[type=submit]").disabled = true;
    Slatt.api("POST", API + "/" + actual.id + "/pago", {
      monto: f.elements.monto.value,
      medio: f.elements.medio.value,
      fecha: f.elements.fecha.value,
      detalle: f.elements.detalle.value,
    })
      .then(function (r) {
        cerrarVentana(f);
        Slatt.aviso("success", "Pago de " + plata(r.monto) + " anotado" + (r.caja ? " (entró en " + r.caja + ")" : "") + ".");
        abrirCuenta(actual.id);
      })
      .catch(function (err) {
        fallo(f, err.message);
      });
  });

  // Cargar deuda
  $id("cc_deuda_boton").addEventListener("click", function () {
    abrirVentana("cc_deuda_ventana");
  });
  $id("cc_deuda_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = this;
    f.querySelector("[type=submit]").disabled = true;
    Slatt.api("POST", API + "/" + actual.id + "/deuda", {
      monto: f.elements.monto.value,
      detalle: f.elements.detalle.value,
      fecha: f.elements.fecha.value,
    })
      .then(function () {
        cerrarVentana(f);
        Slatt.aviso("success", "Deuda cargada.");
        abrirCuenta(actual.id);
      })
      .catch(function (err) {
        fallo(f, err.message);
      });
  });

  /* ------------------------------------------------------------ página */
  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.cuentas_corrientes = {
    showDataTablePage: function () {
      if (Slatt.local && Slatt.local.zona_horaria) ZONA = Slatt.local.zona_horaria;
      Slatt.mostrarPagina("cuentas_corrientes", "view_cuentas_corrientes_page");
      document.title = "Cuentas corrientes - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      verLista();
    },
  };
})();
