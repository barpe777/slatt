/*
 * Módulo CAJA Y VENTAS (pantallas).
 *
 *   #/listado_ventas    qué se vendió, a qué hora y cómo se pagó
 *   #/senas_reservas    señadas y reservadas: cobrar el resto y entregar
 *   #/reporte_ventas    completas, reservadas, señadas y cobros de cuenta corriente (jefes)
 *   #/reporte_dinero    cada movimiento de plata: hora, entró o salió, cuánto, de dónde (jefes)
 *   #/cajas             caja nueva, cerrar, y lista de cajas (N°, fecha, monto); modificar y eliminar (jefes)
 *
 * Además, en la venta: casilla "Se lleva después" (queda reservada). Y al cerrar la
 * caja se abre la siguiente sola, con lo contado menos lo que se retira.
 */
(function () {
  "use strict";

  var API = "slatt/caja_ventas";
  var ZONA = "America/Argentina/Buenos_Aires";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  var jefe = false;

  function plata(n) {
    if (n === null || n === undefined) return "—";
    var v = Number(n);
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function hoy() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function mover(fecha, dias) {
    var p = fecha.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias)).toISOString().slice(0, 10);
  }
  function aviso(pref, texto) {
    var a = $id("cv_" + pref + "_aviso");
    var c = $id("cv_" + pref + "_contenido");
    if (c) c.hidden = !!texto;
    if (!a) return;
    a.hidden = !texto;
    a.textContent = texto || "";
  }
  function formasDePago() {
    var l = (Slatt.local && Slatt.local.formas_de_pago) || [];
    return l.length ? l : ["Efectivo", "Débito", "Crédito", "Transferencia", "MercadoPago"];
  }
  function medios(pagos) {
    return (pagos || [])
      .map(function (p) {
        return '<span class="cv-chip cv-' + origen(p.medio) + '">' + E(p.medio) + " " + plata(p.monto) + "</span>";
      })
      .join(" ");
  }
  function origen(medio) {
    var m = String(medio || "").toLowerCase();
    if (m === "cash" || m.indexOf("efectivo") >= 0) return "efectivo";
    if (m.indexOf("vale") >= 0) return "vale";
    return "banco";
  }

  /* ------------------------------------------------- selector de fechas */
  var periodos = {};
  function armarFechas(pagina, alCambiar) {
    var cont = document.querySelector('[data-cv-fechas="' + pagina + '"]');
    if (!cont || cont.dataset.listo) return;
    cont.dataset.listo = "1";
    cont.innerHTML =
      '<button type="button" class="btn btn-sm btn-outline-secondary" data-cv="antes" title="Antes">‹</button>' +
      '<input type="date" class="form-control form-control-sm" data-cv="desde" aria-label="Desde" />' +
      "<span>a</span>" +
      '<input type="date" class="form-control form-control-sm" data-cv="hasta" aria-label="Hasta" />' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" data-cv="despues" title="Después">›</button>' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" data-cv="hoy">Hoy</button>' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" data-cv="semana">7 días</button>' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" data-cv="mes">Este mes</button>' +
      '<button type="button" class="btn btn-sm btn-outline-secondary cv-imprimir" data-cv="imprimir">Imprimir</button>';
    var p = (periodos[pagina] = { desde: hoy(), hasta: hoy() });
    var desde = cont.querySelector('[data-cv="desde"]');
    var hasta = cont.querySelector('[data-cv="hasta"]');
    function poner() {
      desde.value = p.desde;
      hasta.value = p.hasta;
      alCambiar();
    }
    function dias() {
      return Math.round((Date.parse(p.hasta) - Date.parse(p.desde)) / 864e5) + 1;
    }
    desde.addEventListener("change", function () {
      if (!desde.value) return;
      p.desde = desde.value;
      if (p.hasta < p.desde) p.hasta = p.desde;
      poner();
    });
    hasta.addEventListener("change", function () {
      if (!hasta.value) return;
      p.hasta = hasta.value;
      if (p.hasta < p.desde) p.desde = p.hasta;
      poner();
    });
    cont.addEventListener("click", function (e) {
      var b = e.target.closest("[data-cv]");
      if (!b || b.tagName === "INPUT") return;
      var que = b.dataset.cv;
      var n = dias();
      if (que === "antes") {
        p.desde = mover(p.desde, -n);
        p.hasta = mover(p.hasta, -n);
      } else if (que === "despues") {
        p.desde = mover(p.desde, n);
        p.hasta = mover(p.hasta, n);
      } else if (que === "hoy") {
        p.desde = p.hasta = hoy();
      } else if (que === "semana") {
        p.hasta = hoy();
        p.desde = mover(p.hasta, -6);
      } else if (que === "mes") {
        p.hasta = hoy();
        p.desde = p.hasta.slice(0, 8) + "01";
      } else if (que === "imprimir") {
        return window.print();
      }
      poner();
    });
    desde.value = p.desde;
    hasta.value = p.hasta;
  }
  function periodo(pagina) {
    return periodos[pagina] || { desde: hoy(), hasta: hoy() };
  }

  /* ------------------------------------------------------ una venta */
  function tarjetaVenta(v, opciones) {
    opciones = opciones || {};
    var arts = v.articulos
      .map(function (a) {
        return (a.cantidad !== 1 ? a.cantidad + "× " : "") + E(a.nombre);
      })
      .join(", ");
    var cobros = (v.cobros || [])
      .map(function (c) {
        return '<div class="cv-cobro">Después pagó: ' + medios([c]) + (c.usuario ? " · " + E(c.usuario) : "") + "</div>";
      })
      .join("");
    var acciones = [];
    if (v.debe > 0) acciones.push('<button type="button" class="btn btn-sm btn-primary" data-cv-cobrar="' + E(v.id) + '">Cobrar</button>');
    if (v.estado === "reservada" || (v.debe > 0 && v.entrega !== "entregado"))
      acciones.push('<button type="button" class="btn btn-sm btn-outline-secondary" data-cv-entregar="' + E(v.id) + '">Entregado</button>');
    if (v.estado === "completa" && opciones.reservar)
      acciones.push('<button type="button" class="btn btn-sm btn-link" data-cv-reservar="' + E(v.id) + '">Se lleva después</button>');
    return (
      '<div class="cv-venta cv-est-' + E(v.estado) + '" data-cv-id="' + E(v.id) + '">' +
      '<div class="cv-venta-cab"><span class="cv-hora">' + E(v.hora) + "</span>" +
      '<span class="cv-num">' + E(v.numero) + "</span>" +
      (v.cliente ? '<span class="cv-cliente">' + E(v.cliente) + "</span>" : "") +
      (v.vendedor ? '<span class="cv-vendedor">' + E(v.vendedor) + "</span>" : "") +
      '<span class="cv-total">' + plata(v.total) + "</span></div>" +
      '<div class="cv-arts">' + (arts || "Sin artículos") + "</div>" +
      '<div class="cv-pagos">' + (medios(v.pagos) || '<span class="cv-chip">Sin pagar</span>') +
      ' <span class="cv-estado-venta">' + E(v.estado_texto) + "</span>" +
      (v.devuelto ? ' <span class="cv-estado-venta">Devolución ' + plata(v.devuelto) + "</span>" : "") +
      "</div>" +
      cobros +
      (acciones.length ? '<div class="cv-acciones">' + acciones.join(" ") + "</div>" : "") +
      "</div>"
    );
  }
  function listaVentas(ventas, vacio, opciones) {
    if (!ventas.length) return '<div class="cv-vacio">' + E(vacio) + "</div>";
    return ventas
      .map(function (v) {
        return tarjetaVenta(v, opciones);
      })
      .join("");
  }

  /* --------------------------------------------------- listado de ventas */
  var listado = [];
  function cargarListado() {
    var p = periodo("listado_ventas");
    aviso("lv", "Cargando…");
    $id("cv_lv_lista").innerHTML = "";
    $id("cv_lv_resumen").innerHTML = "";
    Slatt.api("GET", API + "/ventas", p)
      .then(function (r) {
        listado = r.ventas;
        recordar(r.ventas);
        aviso("lv", "");
        pintarListado();
      })
      .catch(function (err) {
        aviso("lv", err.message);
      });
  }
  function pintarListado() {
    var q = ($id("cv_lv_buscar").value || "").toLowerCase().trim();
    var ventas = !q
      ? listado
      : listado.filter(function (v) {
          var t = [v.numero, v.cliente, v.vendedor, v.estado_texto]
            .concat(v.articulos.map(function (a) { return a.nombre; }))
            .concat(v.pagos.map(function (x) { return x.medio; }))
            .join(" ")
            .toLowerCase();
          return t.indexOf(q) >= 0;
        });
    var total = 0;
    var porMedio = {};
    ventas.forEach(function (v) {
      total += v.total;
      v.pagos.forEach(function (x) {
        porMedio[x.medio] = (porMedio[x.medio] || 0) + x.monto;
      });
    });
    $id("cv_lv_resumen").innerHTML = ventas.length
      ? "<b>" + ventas.length + (ventas.length === 1 ? " venta" : " ventas") + "</b> · " + plata(total) + " · " +
        medios(Object.keys(porMedio).map(function (m) { return { medio: m, monto: porMedio[m] }; }))
      : "";
    $id("cv_lv_lista").innerHTML = listaVentas(ventas, q ? "Nada coincide con la búsqueda." : "No hay ventas en estas fechas.", { reservar: true });
  }

  /* ---------------------------------------------------- señas y reservas */
  function cargarSenas() {
    aviso("sr", "Cargando…");
    Slatt.api("GET", API + "/abiertas")
      .then(function (r) {
        aviso("sr", "");
        recordar(r.senadas);
        recordar(r.reservadas);
        $id("cv_sr_senadas").innerHTML = listaVentas(r.senadas, "No hay ventas señadas.");
        $id("cv_sr_reservadas").innerHTML = listaVentas(r.reservadas, "No hay ventas reservadas.");
      })
      .catch(function (err) {
        aviso("sr", err.message);
      });
  }

  /* ---------------------------------------------------- reporte de ventas */
  function numero(titulo, valor, nota) {
    return '<div class="cv-numero"><span>' + E(titulo) + "</span><b>" + valor + "</b>" + (nota ? "<small>" + nota + "</small>" : "") + "</div>";
  }
  function cargarReporte() {
    aviso("rv", "Cargando…");
    Slatt.api("GET", API + "/reporte", periodo("reporte_ventas"))
      .then(function (r) {
        aviso("rv", "");
        recordar(r.completas.ventas);
        recordar(r.reservadas.ventas);
        recordar(r.senadas.ventas);
        $id("cv_rv_numeros").innerHTML =
          numero("Vendido", plata(r.vendidas.total), r.vendidas.cantidad + (r.vendidas.cantidad === 1 ? " venta" : " ventas")) +
          numero("Completas", plata(r.completas.total), r.completas.ventas.length + "") +
          numero("Reservadas", plata(r.reservadas.total), r.reservadas.ventas.length + " sin entregar") +
          numero("Señadas: deben", plata(r.senadas.debe), r.senadas.ventas.length + " ventas") +
          numero("Entró de cuenta corriente", plata(r.cuenta_corriente.total), r.cuenta_corriente.cobros.length + " pagos");
        $id("cv_rv_completas").innerHTML = listaVentas(r.completas.ventas, "Ninguna en estas fechas.");
        $id("cv_rv_reservadas").innerHTML = listaVentas(r.reservadas.ventas, "No hay ventas reservadas.");
        $id("cv_rv_senadas").innerHTML = listaVentas(r.senadas.ventas, "No hay ventas señadas.");
        $id("cv_rv_cc").innerHTML = r.cuenta_corriente.cobros.length
          ? '<table class="cv-tabla"><tr><th>Hora</th><th>Venta</th><th>Cliente</th><th>Cómo pagó</th><th class="cv-monto">Cuánto</th></tr>' +
            r.cuenta_corriente.cobros
              .map(function (c) {
                return "<tr><td>" + E(c.hora) + "</td><td>" + E(c.numero || "—") + "</td><td>" + E(c.cliente) + "</td><td>" + E(c.medio) + '</td><td class="cv-monto">' + plata(c.monto) + "</td></tr>";
              })
              .join("") +
            '<tr class="cv-fila-total"><td colspan="4">Total</td><td class="cv-monto">' + plata(r.cuenta_corriente.total) + "</td></tr></table>"
          : '<div class="cv-vacio">No entró plata de cuenta corriente en estas fechas.</div>';
      })
      .catch(function (err) {
        aviso("rv", err.status === 403 ? "Este reporte es solo para los jefes." : err.message);
      });
  }

  /* ---------------------------------------------------- reporte de dinero */
  var dinero = null;
  var filtroOrigen = "";
  function cargarDinero() {
    aviso("rd", "Cargando…");
    Slatt.api("GET", API + "/dinero", periodo("reporte_dinero"))
      .then(function (r) {
        dinero = r;
        aviso("rd", "");
        pintarDinero();
      })
      .catch(function (err) {
        aviso("rd", err.status === 403 ? "Este reporte es solo para los jefes." : err.message);
      });
  }
  function pintarDinero() {
    var r = dinero;
    if (!r) return;
    var t = r.totales;
    $id("cv_rd_numeros").innerHTML =
      numero("Efectivo", plata(r2(t.efectivo.entro - t.efectivo.salio)), "entró " + plata(t.efectivo.entro) + " · salió " + plata(t.efectivo.salio)) +
      numero("Banco", plata(r2(t.banco.entro - t.banco.salio)), "tarjetas, transferencias y MercadoPago") +
      (t.vale.entro ? numero("Vales", plata(t.vale.entro), "no es plata: cambios de mercadería") : "") +
      (t.sin_medio.entro ? numero("Sin medio", plata(t.sin_medio.entro), "") : "");
    var movs = r.movimientos.filter(function (m) {
      return !filtroOrigen || m.origen === filtroOrigen;
    });
    $id("cv_rd_lista").innerHTML = movs.length
      ? '<table class="cv-tabla cv-dinero"><tr><th>Hora</th><th></th><th class="cv-monto">Cuánto</th><th>De dónde</th><th>Detalle</th></tr>' +
        movs
          .map(function (m) {
            var entro = m.sentido === "entro";
            return (
              '<tr class="' + (entro ? "cv-entro" : "cv-salio") + '"><td>' + E(m.sin_hora ? m.hora.split(" ")[0] : m.hora) + "</td>" +
              "<td>" + (entro ? "Entró" : "Salió") + "</td>" +
              '<td class="cv-monto">' + (entro ? "+ " : "− ") + plata(m.monto) + "</td>" +
              '<td><span class="cv-chip cv-' + E(m.origen) + '">' + E({ efectivo: "Efectivo", banco: "Banco", vale: "Vale" }[m.origen] || m.medio) + "</span>" +
              (m.origen === "banco" ? " " + E(m.medio) : "") + "</td>" +
              "<td>" + E(m.detalle) + (m.usuario ? ' <small class="cv-gris">· ' + E(m.usuario) + "</small>" : "") + "</td></tr>"
            );
          })
          .join("") +
        "</table>"
      : '<div class="cv-vacio">No hubo movimientos de plata en estas fechas.</div>';
  }
  function r2(n) {
    return Math.round(n * 100) / 100;
  }
  $id("cv_rd_filtros").addEventListener("click", function (e) {
    var b = e.target.closest("[data-origen]");
    if (!b) return;
    filtroOrigen = b.dataset.origen;
    [].forEach.call(this.querySelectorAll(".cv-filtro"), function (x) {
      x.classList.toggle("activo", x === b);
    });
    pintarDinero();
  });

  /* ------------------------------------------------------------- cajas */
  /* Una sola pantalla: caja nueva, cerrar la abierta, y la lista de cajas con
     número, fecha y monto (lo que tendría que haber). Modificar y Eliminar: jefes. */
  var ultCajas = { cajas: [], para_abrir: [] };
  var editando = {}; // cajas con "Modificar" abierto
  function cargarCajas() {
    aviso("ca", "Cargando…");
    Slatt.api("GET", API + "/cajas", periodo("cajas"))
      .then(function (r) {
        ultCajas = r;
        if (r.jefe) document.body.classList.add("slatt-jefe");
        aviso("ca", "");
        pintarCajas();
      })
      .catch(function (err) {
        aviso("ca", err.message);
      });
  }
  function diferencia(n) {
    if (n === null || n === undefined) return "Sin contar";
    if (Math.abs(n) < 0.005) return "Justo";
    return (n < 0 ? "Falta " : "Sobra ") + plata(Math.abs(n));
  }
  function miCaja() {
    return String(PosnicPro.local.get("cash_register_id") || "");
  }
  function pintarCajas() {
    var r = ultCajas;
    var nueva = $id("cv_ca_nueva");
    nueva.disabled = !r.para_abrir.length;
    nueva.title = r.para_abrir.length ? "" : "Todas las cajas ya están abiertas.";
    // Las abiertas, arriba, con Cerrar.
    var abiertas = r.cajas.filter(function (c) {
      return c.abierta;
    });
    $id("cv_ca_abiertas").innerHTML = abiertas
      .map(function (c) {
        var puede = r.jefe || c.mia;
        return (
          '<div class="cv-ca-abierta">' +
          '<div><b>' + E(c.caja) + "</b>" + (c.numero ? ' <span class="cv-gris">N° ' + E(c.numero) + "</span>" : "") +
          ' <span class="cv-ca-chip">Abierta</span>' + (c.id === miCaja() ? ' <span class="cv-ca-chip cv-ca-tuya">La estás usando</span>' : "") +
          '<div class="cv-gris">Desde ' + E(c.abrio) + (c.usuario ? " · " + E(c.usuario) : " · libre") + " · " + c.cantidad_ventas + " ventas" +
          (r.jefe ? " · tendría que haber <b>" + plata(c.esperado) + "</b>" : "") + "</div></div>" +
          '<div class="cv-ca-acciones">' +
          (puede && !r.jefe ? '<button type="button" class="btn btn-outline-secondary" data-cv-ca-gasto="' + E(c.id) + '">Anotar gasto</button>' : "") +
          (puede ? '<button type="button" class="btn btn-danger" data-cv-ca-cerrar="' + E(c.id) + '">Cerrar caja</button>' : "") +
          "</div>" +
          (puede && !r.jefe
            ? '<div class="cv-agregar" hidden data-cv-ca-gasto-de="' + E(c.id) + '"><form data-cv-caja-mov="' + E(c.id) + '">' +
              '<input type="hidden" name="tipo" value="gasto" />' +
              '<input class="form-control form-control-sm" name="monto" inputmode="decimal" placeholder="$ monto" required />' +
              '<input class="form-control form-control-sm" name="detalle" maxlength="120" placeholder="¿En qué? (ej: delivery)" required />' +
              '<button type="submit" class="btn btn-sm btn-primary">Anotar</button></form><div class="cv-estado" role="status"></div></div>'
            : "") +
          "</div>"
        );
      })
      .join("");
    // La lista.
    if (!r.cajas.length) {
      $id("cv_ca_lista").innerHTML = '<div class="cv-vacio">No hubo cajas en estas fechas.</div>';
      return;
    }
    var filas = r.cajas
      .map(function (c) {
        var fecha = E(c.abrio) + (c.cerro ? ' <span class="cv-gris">→</span> ' + E(c.cerro) : "");
        var fila =
          '<tr class="' + (c.abierta ? "cv-ca-fila-abierta" : "") + '">' +
          '<td class="cv-ca-num">' + (c.numero ? E(c.numero) : "—") + "</td>" +
          '<td class="cv-ca-fecha">' + fecha + "</td>" +
          "<td>" + E(c.caja) + (c.usuario ? '<div class="cv-gris cv-ca-usuario">' + E(c.usuario) + "</div>" : "") + "</td>" +
          (r.jefe ? '<td class="cv-monto"><b>' + plata(c.esperado) + "</b>" + (c.abierta ? "" : '<div class="cv-ca-dif">' + diferencia(c.diferencia) + "</div>") + "</td>" : "") +
          '<td><span class="cv-ca-chip' + (c.abierta ? "" : " cv-ca-cerrada") + '">' + E(c.estado) + "</span></td>" +
          (r.jefe
            ? '<td class="cv-ca-botones">' +
              '<button type="button" class="btn btn-sm btn-outline-secondary" data-cv-ca-modificar="' + E(c.id) + '">' + (editando[c.id] ? "Listo" : "Modificar") + "</button>" +
              '<button type="button" class="btn btn-sm btn-outline-danger" data-cv-ca-eliminar="' + E(c.id) + '">Eliminar</button>' +
              "</td>"
            : "") +
          "</tr>";
        if (r.jefe && editando[c.id]) fila += '<tr class="cv-ca-editar"><td colspan="6">' + panelCaja(c) + "</td></tr>";
        return fila;
      })
      .join("");
    $id("cv_ca_lista").innerHTML =
      '<table class="cv-tabla cv-ca-tabla"><thead><tr><th>N°</th><th>Fecha</th><th>Caja</th>' +
      (r.jefe ? '<th class="cv-monto">Monto</th>' : "") + "<th>Estado</th>" + (r.jefe ? "<th></th>" : "") +
      "</tr></thead><tbody>" + filas + "</tbody></table>";
  }
  function panelCaja(c) {
    var ventas = c.ventas.length
      ? c.ventas
          .map(function (s) {
            return "<tr><td>" + E(s.numero) + (s.cobro ? " (cobro de saldo)" : "") + (s.agregada ? ' <span class="cv-agregado">agregada</span>' : "") + "</td><td>" + E(s.medio) + '</td><td class="cv-monto">' + plata(s.monto) + "</td></tr>";
          })
          .join("")
      : '<tr><td colspan="3" class="cv-gris">Sin ventas.</td></tr>';
    var movs = c.movimientos.length
      ? c.movimientos
          .map(function (m) {
            var t = { gasto: "Gasto", retiro: "Retiro", ingreso: "Ingreso" }[m.tipo];
            return "<tr><td>" + E(t) + (m.detalle ? ": " + E(m.detalle) : "") + (m.agregado ? ' <span class="cv-agregado">agregado</span>' : "") + "</td><td>" + E(m.hora || "") + '</td><td class="cv-monto">' + (m.tipo === "ingreso" ? "+ " : "− ") + plata(m.monto) + "</td></tr>";
          })
          .join("")
      : '<tr><td colspan="3" class="cv-gris">Sin gastos ni retiros.</td></tr>';
    return (
      '<div class="cv-caja" data-cv-caja="' + E(c.id) + '">' +
      '<div class="cv-caja-numeros">' +
      "<span>Apertura <b>" + plata(c.apertura) + '</b> <button type="button" class="btn btn-link cv-cambiar" data-cv-apertura="' + E(c.id) + '" data-monto="' + E(c.apertura) + '">cambiar</button></span>' +
      "<span>Tendría que haber <b>" + plata(c.esperado) + "</b></span>" +
      "<span>Contado <b>" + plata(c.contado) + "</b></span>" +
      "<span>Diferencia <b>" + diferencia(c.diferencia) + "</b></span>" +
      (c.retiro_cierre ? "<span>Retiro al cerrar <b>" + plata(c.retiro_cierre) + "</b></span>" : "") +
      "</div>" +
      '<details class="cv-detalle"><summary>Ventas (' + c.ventas.length + ") y movimientos (" + c.movimientos.length + ")</summary>" +
      '<table class="cv-tabla">' + ventas + '</table><table class="cv-tabla">' + movs + "</table></details>" +
      '<div class="cv-agregar">' +
      '<form class="cv-form-mov" data-cv-caja-mov="' + E(c.id) + '">' +
      '<select class="form-control form-control-sm" name="tipo"><option value="gasto">Gasto</option><option value="retiro">Retiro</option><option value="ingreso">Ingreso</option></select>' +
      '<input class="form-control form-control-sm" name="monto" inputmode="decimal" placeholder="$ monto" required />' +
      '<input class="form-control form-control-sm" name="detalle" maxlength="120" placeholder="¿En qué? (ej: delivery)" />' +
      '<button type="submit" class="btn btn-sm btn-outline-secondary">Agregar</button></form>' +
      '<form class="cv-form-venta" data-cv-caja-venta="' + E(c.id) + '">' +
      '<input class="form-control form-control-sm" name="numero" placeholder="N° de venta olvidada (ej: 12)" required />' +
      '<button type="submit" class="btn btn-sm btn-outline-secondary">Pasar a esta caja</button></form>' +
      '<div class="cv-estado" role="status"></div>' +
      "</div></div>"
    );
  }
  function cajaPorId(id) {
    return ultCajas.cajas.filter(function (c) {
      return c.id === id;
    })[0];
  }

  $id("cajas").addEventListener("click", function (e) {
    var b;
    // Cambiar la plata inicial: el número se vuelve un campo editable.
    if ((b = e.target.closest("[data-cv-apertura]"))) {
      var span = b.parentNode;
      span.innerHTML =
        'Apertura <form class="cv-form-apertura" data-cv-caja-apertura="' + E(b.dataset.cvApertura) + '">' +
        '<input class="form-control form-control-sm" name="monto" inputmode="decimal" value="' + E(String(b.dataset.monto).replace(".", ",")) + '" required />' +
        '<button type="submit" class="btn btn-sm btn-primary">Guardar</button></form>';
      var campo = span.querySelector("input");
      campo.focus();
      campo.select();
    } else if ((b = e.target.closest("[data-cv-ca-modificar]"))) {
      var id = b.dataset.cvCaModificar;
      editando[id] = !editando[id];
      pintarCajas();
    } else if ((b = e.target.closest("[data-cv-ca-eliminar]"))) {
      eliminarCaja(b);
    } else if ((b = e.target.closest("[data-cv-ca-cerrar]"))) {
      abrirCierre(b.dataset.cvCaCerrar);
    } else if ((b = e.target.closest("[data-cv-ca-gasto]"))) {
      var panel = document.querySelector('[data-cv-ca-gasto-de="' + b.dataset.cvCaGasto + '"]');
      panel.hidden = !panel.hidden;
      if (!panel.hidden) panel.querySelector("[name=monto]").focus();
    }
  });

  $id("cajas").addEventListener("submit", function (e) {
    var f = e.target;
    if (f.dataset.cvCajaApertura) {
      e.preventDefault();
      var bot = f.querySelector("button");
      bot.disabled = true;
      Slatt.api("POST", API + "/cajas/" + f.dataset.cvCajaApertura + "/apertura", { monto: f.elements.monto.value })
        .then(function (r) {
          Slatt.aviso("success", r.caja + ": ahora arranca con " + plata(r.apertura) + ".");
          cargarCajas();
        })
        .catch(function (err) {
          bot.disabled = false;
          Slatt.aviso("error", err.message);
        });
      return;
    }
    var id = f.dataset.cvCajaMov || f.dataset.cvCajaVenta;
    if (!id) return;
    e.preventDefault();
    var estado = f.parentNode.querySelector(".cv-estado");
    var datos = {};
    [].forEach.call(f.elements, function (x) {
      if (x.name) datos[x.name] = x.value;
    });
    var url = API + "/cajas/" + id + (f.dataset.cvCajaMov ? "/movimiento" : "/venta");
    var boton = f.querySelector("button");
    boton.disabled = true;
    estado.className = "cv-estado";
    estado.textContent = "Guardando…";
    Slatt.api("POST", url, datos)
      .then(function (r) {
        Slatt.aviso("success", f.dataset.cvCajaMov ? "Anotado en " + r.caja + "." : "Venta " + r.numero + " pasada a " + r.caja + ".");
        cargarCajas();
      })
      .catch(function (err) {
        boton.disabled = false;
        estado.className = "cv-estado error";
        estado.textContent = err.message;
      });
  });

  /* Eliminar: segundo toque para confirmar (sin ventanas del navegador). */
  function eliminarCaja(b) {
    var c = cajaPorId(b.dataset.cvCaEliminar);
    if (!c) return;
    if (b.dataset.seguro !== "1") {
      b.dataset.seguro = "1";
      b.textContent = "¿Seguro? Tocá de nuevo";
      return;
    }
    b.disabled = true;
    Slatt.api("POST", API + "/cajas/" + c.id + "/eliminar")
      .then(function (r) {
        if (c.id === miCaja()) olvidarCaja();
        Slatt.aviso("success", r.caja + (r.numero ? " N° " + r.numero : "") + " eliminada.");
        delete editando[c.id];
        cargarCajas();
      })
      .catch(function (err) {
        b.disabled = false;
        b.dataset.seguro = "";
        b.textContent = "Eliminar";
        Slatt.aviso("error", err.message);
      });
  }
  /* Esta pantalla deja de usar la caja (cerrada o eliminada). */
  function olvidarCaja() {
    PosnicPro.local.set("cash_register_id", "");
    PosnicPro.local.set("Registerstatus", "Closed");
    PosnicPro.local.set("userRegisterStatus", "Closed");
    try {
      db.currentregister.put({ id: "1", register_id: PosnicPro.local.get("register_id"), register_name: PosnicPro.local.get("register_name"), register_status: "close" });
    } catch (e) {
      /* sin base local */
    }
  }
  function ponerCaja(cashId, registerId, nombre) {
    PosnicPro.local.set("cash_register_id", cashId);
    PosnicPro.local.set("register_id", registerId);
    PosnicPro.local.set("register_name", nombre);
    PosnicPro.local.set("Registerstatus", "Opened");
    PosnicPro.local.set("userRegisterStatus", "Open");
    PosnicPro.local.set("hourAlertregister", "false");
    try {
      db.currentregister.put({ id: "1", register_id: registerId, register_name: nombre, register_status: "open" });
    } catch (e) {
      /* sin base local */
    }
    try {
      if (PosnicPro.users && PosnicPro.users.registerMenuDetails) PosnicPro.users.registerMenuDetails();
    } catch (e) {
      /* nada */
    }
  }

  /* Ventanas de caja nueva y de cierre. */
  function ventana(id) {
    var v = $id(id);
    var f = v.querySelector("form");
    f.reset();
    var st = f.querySelector(".cv-estado");
    st.className = "cv-estado";
    st.textContent = "";
    f.querySelector("[type=submit]").disabled = false;
    v.hidden = false;
    return f;
  }
  function falloVentana(f, texto) {
    var st = f.querySelector(".cv-estado");
    st.className = "cv-estado error";
    st.textContent = texto;
    f.querySelector("[type=submit]").disabled = false;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cv-ca-cerrar-ventana]");
    if (b) b.closest(".cv-fondo").hidden = true;
  });
  function pedido(metodo, url, datos) {
    return new Promise(function (ok, mal) {
      PosnicPro.request(
        { method: metodo, url: url, data: JSON.stringify(datos) },
        function (r) {
          if (r && r.type === "success") ok(r);
          else mal(new Error((r && r.message) || "No se pudo."));
        },
        function (xhr) {
          var m = "No se pudo.";
          try {
            m = JSON.parse(xhr.responseText).message || m;
          } catch (e) {
            /* nada */
          }
          mal(new Error(m));
        },
      );
    });
  }

  $id("cv_ca_nueva").addEventListener("click", function () {
    var f = ventana("cv_ca_nueva_ventana");
    f.elements.caja.innerHTML = ultCajas.para_abrir
      .map(function (c, i) {
        return '<option value="' + i + '">' + E(c.register_name) + "</option>";
      })
      .join("");
    f.elements.monto.focus();
  });
  $id("cv_ca_nueva_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = this;
    var c = ultCajas.para_abrir[Number(f.elements.caja.value)];
    if (!c) return;
    f.querySelector("[type=submit]").disabled = true;
    pedido("POST", "registers/registerAdd", { register_name: c.register_name, register_Id: c.register_id, opening_float: montoEscrito(f.elements.monto.value) })
      .then(function (r) {
        ponerCaja(r.data, c.register_id, c.register_name);
        $id("cv_ca_nueva_ventana").hidden = true;
        Slatt.aviso("success", "Abriste " + c.register_name + ".");
        cargarCajas();
      })
      .catch(function (err) {
        falloVentana(f, err.message);
      });
  });

  var cerrando = null;
  function abrirCierre(id) {
    var c = cajaPorId(id);
    if (!c) return;
    cerrando = c;
    var f = ventana("cv_ca_cierre_ventana");
    f.querySelector("[data-cv-ca-nombre]").textContent = c.caja + (c.numero ? " N° " + c.numero : "");
    f.querySelector("[data-cv-ca-esperado]").innerHTML = ultCajas.jefe
      ? "Tendría que haber <b>" + plata(c.esperado) + "</b> en efectivo."
      : "Contá los billetes y anotá cuánto hay.";
    setTimeout(function () {
      f.elements.contado.focus();
    }, 50);
  }
  $id("cv_ca_cierre_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = this;
    var c = cerrando;
    if (!c) return;
    f.querySelector("[type=submit]").disabled = true;
    var contado = montoEscrito(f.elements.contado.value);
    var eraMia = c.id === miCaja();
    pedido("POST", "registers/registerCountedAmount", { register_row_Id: c.id, payment_Type: "cash", countedAmount: contado })
      .then(function () {
        // Cerrar dispara la ventana de "caja siguiente" (despuesDeCerrar).
        cerradaDeOtro = !eraMia;
        if (eraMia) olvidarCaja();
        return pedido("POST", "registers/registerClose", { cash_register_id: c.id });
      })
      .then(function () {
        $id("cv_ca_cierre_ventana").hidden = true;
        cerrando = null;
        Slatt.aviso("success", c.caja + " cerrada.");
        cargarCajas();
      })
      .catch(function (err) {
        cerradaDeOtro = false;
        falloVentana(f, err.message);
      });
  });

  /* ------------------------------------------- cobrar / entregar / reservar */
  var ventaACobrar = null;
  /* Las ventas que se mostraron, para abrir "Cobrar" desde cualquier pantalla. */
  var cache = {};
  function recordar(lista) {
    (lista || []).forEach(function (v) {
      cache[v.id] = v;
    });
  }

  function recargarVisible() {
    var h = location.hash;
    if (/listado_ventas/.test(h)) cargarListado();
    else if (/senas_reservas/.test(h)) cargarSenas();
    else if (/reporte_ventas/.test(h)) cargarReporte();
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-cv-cobrar],[data-cv-entregar],[data-cv-reservar]");
    if (!b) return;
    if (b.dataset.cvCobrar) return abrirCobro(b.dataset.cvCobrar);
    var estado = b.dataset.cvEntregar ? "entregado" : "pendiente";
    b.disabled = true;
    Slatt.api("POST", API + "/entrega", { venta: b.dataset.cvEntregar || b.dataset.cvReservar, estado: estado })
      .then(function () {
        Slatt.aviso("success", estado === "entregado" ? "Marcada como entregada." : "Queda reservada: se la lleva después.");
        recargarVisible();
      })
      .catch(function (err) {
        b.disabled = false;
        Slatt.aviso("error", err.message);
      });
  });

  function abrirCobro(id) {
    var v = cache[id];
    if (!v) return;
    ventaACobrar = v;
    $id("cv_cobrar_numero").textContent = v.numero;
    $id("cv_cobrar_info").innerHTML =
      (v.cliente ? E(v.cliente) + " · " : "") + "Total " + plata(v.total) + " · <b>debe " + plata(v.debe) + "</b>";
    $id("cv_cobrar_monto").value = String(v.debe).replace(".", ",");
    $id("cv_cobrar_medio").innerHTML = formasDePago()
      .map(function (m) {
        return "<option>" + E(m) + "</option>";
      })
      .join("");
    $id("cv_cobrar_lleva").checked = true;
    $id("cv_cobrar_estado").textContent = "";
    $id("cv_cobrar_ok").disabled = false;
    $id("cv_cobrar").hidden = false;
    $id("cv_cobrar_monto").focus();
    $id("cv_cobrar_monto").select();
  }
  $id("cv_cobrar_cancelar").addEventListener("click", function () {
    $id("cv_cobrar").hidden = true;
  });
  $id("cv_cobrar_form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!ventaACobrar) return;
    $id("cv_cobrar_ok").disabled = true;
    $id("cv_cobrar_estado").className = "cv-estado";
    $id("cv_cobrar_estado").textContent = "Cobrando…";
    Slatt.api("POST", API + "/cobrar", {
      venta: ventaACobrar.id,
      monto: $id("cv_cobrar_monto").value,
      medio: $id("cv_cobrar_medio").value,
      se_lo_lleva: $id("cv_cobrar_lleva").checked,
    })
      .then(function (r) {
        $id("cv_cobrar").hidden = true;
        Slatt.aviso("success", "Cobrado " + plata(r.cobrado) + (r.debe > 0 ? ". Todavía debe " + plata(r.debe) + "." : ". Ya está paga."));
        recargarVisible();
      })
      .catch(function (err) {
        $id("cv_cobrar_ok").disabled = false;
        $id("cv_cobrar_estado").className = "cv-estado error";
        $id("cv_cobrar_estado").textContent = err.message;
      });
  });

  /* -------------------------------- en la venta: "Se lleva después" */
  function ponerEnCobro() {
    var formas = $id("payment_id");
    var tender = $id("tenderpage");
    if (!formas || !tender || tender.querySelector(".cv-reserva")) return;
    var div = document.createElement("label");
    div.className = "cv-reserva";
    div.innerHTML = '<input type="checkbox" id="cv_reservar" /> Se lleva después <small>(queda reservada)</small>';
    formas.parentNode.insertBefore(div, formas.nextSibling);
  }
  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) ponerEnCobro();
  }, 500);

  $(document).ajaxSuccess(function (ev, xhr, opciones) {
    if (!opciones || !/^POST$/i.test(opciones.type || opciones.method || "")) return;
    var url = opciones.url || "";
    var r = xhr && xhr.responseJSON;
    if (!r || r.type !== "success") return;
    // Venta nueva guardada: si tildaron "Se lleva después", queda reservada.
    if (/(^|\/)sales(\?|$)/.test(url)) {
      var casilla = $id("cv_reservar");
      var id = r.data && r.data.sales_id;
      if (!casilla || !casilla.checked || !id) return;
      casilla.checked = false;
      Slatt.api("POST", API + "/entrega", { venta: String(id), estado: "pendiente" })
        .then(function () {
          Slatt.aviso("success", "Venta reservada: aparece en Caja → Señas y reservas hasta que la entregues.");
        })
        .catch(function (err) {
          Slatt.aviso("error", "La venta se guardó, pero no quedó como reservada: " + err.message);
        });
      return;
    }
    // Caja cerrada: se abre la siguiente.
    if (/registers\/registerClose/.test(url)) {
      var datos = {};
      try {
        datos = JSON.parse(opciones.data || "{}");
      } catch (e) {
        /* nada */
      }
      if (datos.cash_register_id) despuesDeCerrar(String(datos.cash_register_id));
    }
  });

  /* ------------------------------------- al cerrar, abrir la siguiente */
  var cerrada = null;
  var cerradaDeOtro = false; // un jefe cerró la caja de otro: no se la pone a él
  function despuesDeCerrar(id) {
    cerrada = id;
    if (!jefe) return abrirSiguiente(0);
    Slatt.api("POST", API + "/siguiente", { cerrada: id, ver: true })
      .then(function (r) {
        $id("cv_siguiente_info").innerHTML =
          "En " + E(r.caja) + " quedaron <b>" + plata(r.base) + "</b>" + (r.contado ? " (lo contado)." : " (lo que tendría que haber: no se contó).");
        $id("cv_siguiente_retiro").value = "";
        $id("cv_siguiente_retiro").dataset.base = r.base;
        $id("cv_siguiente_queda").textContent = "La caja siguiente arranca con " + plata(r.base) + ".";
        $id("cv_siguiente_estado").textContent = "";
        $id("cv_siguiente_ok").disabled = false;
        $id("cv_siguiente").hidden = false;
        $id("cv_siguiente_retiro").focus();
      })
      .catch(function () {
        abrirSiguiente(0);
      });
  }
  function montoEscrito(t) {
    t = String(t || "").replace(/[$\s]/g, "");
    if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    var n = parseFloat(t);
    return isFinite(n) ? n : 0;
  }
  $id("cv_siguiente_retiro").addEventListener("input", function () {
    var base = Number(this.dataset.base) || 0;
    var queda = Math.max(0, r2(base - montoEscrito(this.value)));
    $id("cv_siguiente_queda").textContent = "La caja siguiente arranca con " + plata(queda) + ".";
  });
  $id("cv_siguiente_form").addEventListener("submit", function (e) {
    e.preventDefault();
    $id("cv_siguiente_ok").disabled = true;
    abrirSiguiente($id("cv_siguiente_retiro").value);
  });
  function abrirSiguiente(retiro) {
    if (!cerrada) return;
    Slatt.api("POST", API + "/siguiente", { cerrada: cerrada, retiro: retiro || 0 })
      .then(function (r) {
        $id("cv_siguiente").hidden = true;
        cerrada = null;
        // La caja nueva queda puesta en esta pantalla, igual que cuando se abre a mano
        // (salvo que un jefe haya cerrado la caja de otro).
        if (!cerradaDeOtro) ponerCaja(r.id, r.register_id, r.register_name);
        cerradaDeOtro = false;
        try {
          if (PosnicPro.registers && PosnicPro.registers.renderOverview) PosnicPro.registers.renderOverview();
        } catch (e) {
          /* la pantalla de caja no está cargada */
        }
        if (/#\/cajas/.test(location.hash)) cargarCajas();
        Slatt.aviso("success", "Se abrió " + r.register_name + (jefe ? " con " + plata(r.apertura) : "") + (r.retiro ? " (retiraste " + plata(r.retiro) + ")" : "") + ".");
      })
      .catch(function (err) {
        $id("cv_siguiente_ok").disabled = false;
        $id("cv_siguiente").hidden = false;
        $id("cv_siguiente_estado").className = "cv-estado error";
        $id("cv_siguiente_estado").textContent = "No se pudo abrir la caja siguiente: " + err.message;
      });
  }

  /* Al entrar a vender sin caja propia, Posnic pide elegir una. Si hay una que se
     abrió sola al cerrar la anterior, se toma esa sin preguntar. */
  var tomando = false;
  var ultimoIntento = 0;
  setInterval(function () {
    // Una vez cada 20 segundos como mucho, mientras Posnic muestre "Selección de caja".
    if (tomando || Date.now() - ultimoIntento < 20000) return;
    if (!$("#salesRegisterModal").hasClass("show")) return;
    tomarLibre();
  }, 700);
  function tomarLibre() {
    tomando = true;
    ultimoIntento = Date.now();
    Slatt.api("GET", API + "/libre")
      .then(function (c) {
        if (!c) return;
        return new Promise(function (listo) {
          PosnicPro.request(
            {
              method: "POST",
              url: "registers/registerAdd",
              data: JSON.stringify({ register_name: c.register_name, register_Id: c.register_id, opening_float: 0 }),
            },
            function (r) {
              if (r && r.type === "success") {
                try {
                  db.currentregister.put({ id: "1", register_id: c.register_id, register_name: c.register_name, register_status: "open" });
                } catch (e) {
                  /* sin base local */
                }
                PosnicPro.local.set("cash_register_id", r.data);
                PosnicPro.local.set("register_id", c.register_id);
                PosnicPro.local.set("register_name", c.register_name);
                PosnicPro.local.set("userRegisterStatus", "Open");
                $("#salesRegisterModal").modal("hide");
                Slatt.aviso("success", "Seguís con " + c.register_name + ".");
              }
              listo();
            },
            function () {
              listo();
            },
          );
        });
      })
      .catch(function () {})
      .then(function () {
        tomando = false;
      });
  }

  /* ------------------------------------------------------------ páginas */
  Slatt.api("GET", API + "/acceso")
    .then(function (a) {
      jefe = !!(a && a.jefe);
      if (jefe) document.body.classList.add("slatt-jefe");
    })
    .catch(function () {});

  $id("cv_lv_buscar").addEventListener("input", pintarListado);

  function pagina(id, titulo, cargar, conFechas) {
    window.PosnicPro = window.PosnicPro || {};
    PosnicPro[id] = {
      showDataTablePage: function () {
        if (Slatt.local && Slatt.local.zona_horaria) ZONA = Slatt.local.zona_horaria;
        Slatt.mostrarPagina(id, "view_" + id + "_page");
        document.title = titulo + " - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
        if (conFechas) armarFechas(id, cargar);
        cargar();
      },
    };
  }
  pagina("listado_ventas", "Listado de ventas", cargarListado, true);
  pagina("senas_reservas", "Señas y reservas", cargarSenas, false);
  pagina("reporte_ventas", "Reporte de ventas", cargarReporte, true);
  pagina("reporte_dinero", "Reporte de dinero", cargarDinero, true);
  pagina("cajas", "Cajas", cargarCajas, true);
  // La dirección vieja lleva a la pantalla nueva.
  PosnicPro.cajas_anteriores = {
    showDataTablePage: function () {
      location.replace("#/cajas");
    },
  };
})();
