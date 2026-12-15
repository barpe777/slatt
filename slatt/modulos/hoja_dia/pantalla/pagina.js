/*
 * Módulo HOJA DEL DÍA (pantalla).
 *
 * #/hoja_dia        La hoja amarilla del local, armada sola: tres columnas
 *                   (Efectivo, Tarjeta, Transferencia; Vale y Otros si hubo), los
 *                   totales por medio, EFVO - GTOS = SUBTOTAL - RETIRO = SALDO, y el
 *                   porcentaje de cada medio. Pestaña Mes: un renglón por día, lo más
 *                   vendido y por tipo. Solo la dueña (el servidor no se lo da a nadie más).
 * #/hoja_dia_gasto  Anotar un gasto (cualquiera) o un retiro (la dueña) en la caja abierta.
 *
 * También: la vendedora cierra la caja "a ciegas" (pagina.css esconde lo que tendría
 * que haber y la diferencia si el usuario no es jefe).
 */
(function () {
  "use strict";

  var API = "slatt/hoja_dia";
  var ZONA = "America/Argentina/Buenos_Aires";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  function plata(n) {
    if (n === null || n === undefined) return "—";
    return "$ " + Number(n).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function hoy() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function mover(fecha, dias) {
    var p = fecha.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias)).toISOString().slice(0, 10);
  }
  function moverMes(mes, n) {
    var p = mes.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1 + n, 1)).toISOString().slice(0, 7);
  }
  function fechaLarga(f) {
    var p = f.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
    return d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  function aviso(id, texto) {
    $id(id).hidden = !texto;
    $id(id).textContent = texto || "";
  }

  /* ---------------------------------------------------------------- día */
  function barras(lista) {
    var conMonto = lista.filter(function (c) {
      return c.total || c.monto;
    });
    if (!conMonto.length) return "";
    return (
      '<div class="hd-barras">' +
      conMonto
        .map(function (c) {
          return (
            '<div class="hd-barra"><span class="hd-barra-nom">' + E(c.titulo || c.medio) + "</span>" +
            '<span class="hd-barra-fondo"><span style="width:' + Math.max(2, c.porcentaje) + '%"></span></span>' +
            '<span class="hd-barra-pct">' + E(c.porcentaje) + "%</span></div>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function pintarHoja(h) {
    var cols = h.columnas.filter(function (c) {
      return ["efectivo", "tarjeta", "transferencia"].indexOf(c.id) !== -1 || c.filas.length;
    });
    var largo = Math.max.apply(null, [8].concat(cols.map(function (c) { return c.filas.length; })));
    var html =
      '<div class="hd-cab"><div>FECHA <b>' + E(fechaLarga(h.fecha)) + "</b></div><div>CAJA <b>" +
      E(h.cajas.join(", ") || "—") + "</b> · " + E(h.caja.estado) + "</div></div>";
    html += '<table class="hd-planilla"><thead><tr>';
    cols.forEach(function (c) {
      html += '<th colspan="2">' + E(c.titulo.toUpperCase()) + "</th>";
    });
    html += "</tr></thead><tbody>";
    for (var i = 0; i < largo; i++) {
      html += "<tr>";
      cols.forEach(function (c) {
        var f = c.filas[i];
        html += f
          ? '<td class="hd-det" title="' + E(f.venta + (f.clienta ? " · " + f.clienta : "")) + '"><span class="hd-hora">' + E(f.hora) + "</span> " + E(f.detalle) +
            (c.id === "tarjeta" || c.id === "otros" ? ' <i class="hd-medio">' + E(f.medio) + "</i>" : "") +
            '</td><td class="hd-monto">' + plata(f.monto) + "</td>"
          : '<td class="hd-det"></td><td class="hd-monto"></td>';
      });
      html += "</tr>";
    }
    html += "</tbody></table>";

    var vta = function (id) {
      var c = h.columnas.find(function (x) { return x.id === id; });
      return c ? c.total : 0;
    };
    var extra = h.columnas.filter(function (c) {
      return ["vale", "otros"].indexOf(c.id) !== -1 && c.total;
    });
    html +=
      '<div class="hd-pie"><table class="hd-totales">' +
      "<tr><th>VTA EFVO</th><td>" + plata(vta("efectivo")) + "</td></tr>" +
      "<tr><th>VTA TARJETA</th><td>" + plata(vta("tarjeta")) + "</td></tr>" +
      "<tr><th>VTA TRANSF</th><td>" + plata(vta("transferencia")) + "</td></tr>" +
      extra.map(function (c) { return "<tr><th>VTA " + E(c.titulo.toUpperCase()) + "</th><td>" + plata(c.total) + "</td></tr>"; }).join("") +
      '<tr class="hd-fuerte"><th>TOTAL VENTAS</th><td>' + plata(h.total_ventas) + "</td></tr>" +
      "</table>" +
      '<table class="hd-totales">' +
      "<tr><th>EFVO</th><td>" + plata(h.caja.efectivo) + "</td></tr>" +
      "<tr><th>GTOS</th><td>− " + plata(h.caja.gastos) + "</td></tr>" +
      '<tr class="hd-fuerte"><th>SUBTOTAL</th><td>' + plata(h.caja.subtotal) + "</td></tr>" +
      "<tr><th>RETIRO</th><td>− " + plata(h.caja.retiros) + "</td></tr>" +
      '<tr class="hd-fuerte"><th>SALDO</th><td>' + plata(h.caja.saldo) + "</td></tr>" +
      "</table></div>";

    var notas = [];
    notas.push(h.ventas + (h.ventas === 1 ? " venta" : " ventas"));
    if (h.caja.apertura) notas.push("la caja abrió con " + plata(h.caja.apertura));
    if (h.a_cuenta) notas.push("quedó a cobrar (señas / cuenta corriente) " + plata(h.a_cuenta));
    if (h.devoluciones) notas.push("devoluciones " + plata(h.devoluciones));
    if (h.caja.contado !== null)
      notas.push(
        "al cerrar contaron " + plata(h.caja.contado) +
          (h.caja.diferencia === null || Math.abs(h.caja.diferencia) < 0.005
            ? " (justo)"
            : h.caja.diferencia < 0
              ? " (falta " + plata(-h.caja.diferencia) + ")"
              : " (sobra " + plata(h.caja.diferencia) + ")"),
      );
    html += '<div class="hd-nota">' + E(notas.join(" · ")) + "</div>";

    html += '<div class="hd-subtitulo">¿Con qué se vende más?</div>' + (barras(h.medios) || '<div class="hd-nota">Sin cobros este día.</div>');

    if (h.movimientos.length)
      html +=
        '<div class="hd-subtitulo">Gastos y retiros</div><table class="hd-tabla">' +
        h.movimientos
          .map(function (m) {
            return "<tr><td>" + E(m.hora) + "</td><td>" + E(m.tipo === "retiro" ? "Retiro" : "Gasto") + "</td><td>" + E(m.detalle) + "</td><td>" + E(m.usuario) + '</td><td class="hd-monto">' + plata(m.monto) + "</td></tr>";
          })
          .join("") +
        "</table>";

    $id("hd_hoja").innerHTML = html;
    $id("hd_hoja").hidden = false;
    aviso("hd_dia_aviso", "");
  }

  function cargarDia() {
    var f = $id("hd_dia").value || hoy();
    $id("hd_hoja").hidden = true;
    aviso("hd_dia_aviso", "Cargando…");
    Slatt.api("GET", API, { fecha: f })
      .then(pintarHoja)
      .catch(function (err) {
        aviso("hd_dia_aviso", err.message);
      });
  }

  /* ---------------------------------------------------------------- mes */
  function pintarMes(m) {
    var cols = m.columnas.filter(function (c) {
      return ["efectivo", "tarjeta", "transferencia"].indexOf(c.id) !== -1 || c.total;
    });
    var html =
      '<div class="hd-numeros">' +
      '<div class="hd-numero"><span>Total vendido</span><b>' + plata(m.total_ventas) + "</b></div>" +
      '<div class="hd-numero"><span>Ventas</span><b>' + E(m.ventas) + "</b></div>" +
      '<div class="hd-numero"><span>Promedio por venta</span><b>' + plata(m.ventas ? m.total_ventas / m.ventas : 0) + "</b></div>" +
      '<div class="hd-numero"><span>Gastos / Retiros</span><b>' + plata(m.gastos) + " / " + plata(m.retiros) + "</b></div>" +
      "</div>";
    html += '<div class="hd-subtitulo">¿Con qué se vende más?</div>' + (barras(m.medios) || "");
    html +=
      '<div class="hd-subtitulo">Día por día</div><div class="hd-scroll"><table class="hd-tabla"><thead><tr><th>Día</th><th>Ventas</th>' +
      cols.map(function (c) { return "<th>" + E(c.titulo) + "</th>"; }).join("") +
      "<th>Total</th><th>Gastos</th><th>Retiros</th></tr></thead><tbody>" +
      (m.dias.length
        ? m.dias
            .map(function (d) {
              return (
                '<tr><td><a href="#" class="hd-ir-dia" data-fecha="' + E(d.fecha) + '">' + E(Slatt.fecha(d.fecha)) + "</a></td><td>" + E(d.ventas) + "</td>" +
                cols.map(function (c) { return '<td class="hd-monto">' + plata(d[c.id]) + "</td>"; }).join("") +
                '<td class="hd-monto"><b>' + plata(d.total) + '</b></td><td class="hd-monto">' + plata(d.gastos) + '</td><td class="hd-monto">' + plata(d.retiros) + "</td></tr>"
              );
            })
            .join("")
        : '<tr><td colspan="9">Sin ventas este mes.</td></tr>') +
      '</tbody><tfoot><tr><th>Total</th><th>' + E(m.ventas) + "</th>" +
      cols.map(function (c) { return '<th class="hd-monto">' + plata(c.total) + "</th>"; }).join("") +
      '<th class="hd-monto">' + plata(m.total_ventas) + '</th><th class="hd-monto">' + plata(m.gastos) + '</th><th class="hd-monto">' + plata(m.retiros) + "</th></tr></tfoot></table></div>";
    html +=
      '<div class="hd-dos"><div><div class="hd-subtitulo">Lo más vendido</div><table class="hd-tabla">' +
      (m.mas_vendidos.length
        ? m.mas_vendidos
            .map(function (x) {
              return "<tr><td>" + E(x.nombre) + "</td><td>" + E(x.cantidad) + ' u.</td><td class="hd-monto">' + plata(x.total) + "</td></tr>";
            })
            .join("")
        : "<tr><td>—</td></tr>") +
      '</table></div><div><div class="hd-subtitulo">Por tipo de prenda</div><table class="hd-tabla">' +
      (m.por_tipo.length
        ? m.por_tipo
            .map(function (x) {
              return "<tr><td>" + E(x.tipo) + "</td><td>" + E(x.cantidad) + ' u.</td><td class="hd-monto">' + plata(x.total) + "</td></tr>";
            })
            .join("")
        : "<tr><td>—</td></tr>") +
      "</table></div></div>";
    $id("hd_mes_cont").innerHTML = html;
    $id("hd_mes_cont").hidden = false;
    aviso("hd_mes_aviso", "");
  }

  function cargarMes() {
    var m = $id("hd_mes").value || hoy().slice(0, 7);
    $id("hd_mes_cont").hidden = true;
    aviso("hd_mes_aviso", "Cargando…");
    Slatt.api("GET", API + "/mes", { mes: m })
      .then(pintarMes)
      .catch(function (err) {
        aviso("hd_mes_aviso", err.message);
      });
  }

  function vista(v) {
    $id("hd_v_dia").hidden = v !== "dia";
    $id("hd_v_mes").hidden = v !== "mes";
    Array.prototype.forEach.call(document.querySelectorAll(".hd-pestana"), function (b) {
      b.classList.toggle("activa", b.getAttribute("data-hd-vista") === v);
    });
    if (v === "dia") cargarDia();
    else cargarMes();
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest) return;
    var p = t.closest("[data-hd-vista]");
    if (p) return vista(p.getAttribute("data-hd-vista"));
    if (t.closest(".hd-imprimir")) return window.print();
    var d = t.closest(".hd-ir-dia");
    if (d) {
      e.preventDefault();
      $id("hd_dia").value = d.getAttribute("data-fecha");
      vista("dia");
    }
  });
  $id("hd_dia").addEventListener("change", cargarDia);
  $id("hd_antes").addEventListener("click", function () {
    $id("hd_dia").value = mover($id("hd_dia").value || hoy(), -1);
    cargarDia();
  });
  $id("hd_despues").addEventListener("click", function () {
    $id("hd_dia").value = mover($id("hd_dia").value || hoy(), 1);
    cargarDia();
  });
  $id("hd_hoy").addEventListener("click", function () {
    $id("hd_dia").value = hoy();
    cargarDia();
  });
  $id("hd_mes").addEventListener("change", cargarMes);
  $id("hd_mes_antes").addEventListener("click", function () {
    $id("hd_mes").value = moverMes($id("hd_mes").value || hoy().slice(0, 7), -1);
    cargarMes();
  });
  $id("hd_mes_despues").addEventListener("click", function () {
    $id("hd_mes").value = moverMes($id("hd_mes").value || hoy().slice(0, 7), 1);
    cargarMes();
  });

  /* ------------------------------------------------------ gastos y retiros */
  function cargarMovs() {
    Slatt.api("GET", API + "/movimientos")
      .then(function (l) {
        $id("hd_movs").innerHTML = l.length
          ? l
              .map(function (m) {
                return "<tr><td>" + E(m.hora) + "</td><td>" + E(m.tipo === "retiro" ? "Retiro" : "Gasto") + "</td><td>" + E(m.detalle) + '</td><td class="hd-monto">' + plata(m.monto) + "</td></tr>";
              })
              .join("")
          : '<tr><td class="hd-nota">Nada anotado hoy.</td></tr>';
      })
      .catch(function () {});
  }
  $id("hd_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var tipo = (document.querySelector('input[name="hd_tipo"]:checked') || {}).value || "gasto";
    var boton = $id("hd_anotar");
    boton.disabled = true;
    Slatt.api("POST", API + "/movimiento", { tipo: tipo, monto: $id("hd_monto").value, detalle: $id("hd_detalle").value })
      .then(function (r) {
        boton.disabled = false;
        $id("hd_monto").value = "";
        $id("hd_detalle").value = "";
        $id("hd_estado").className = "hd-estado hd-ok";
        $id("hd_estado").textContent = "Anotado: " + (r.tipo === "retiro" ? "retiro" : "gasto") + " de " + plata(r.monto) + " en " + r.caja + ".";
        cargarMovs();
      })
      .catch(function (err) {
        boton.disabled = false;
        $id("hd_estado").className = "hd-estado hd-error";
        $id("hd_estado").textContent = err.message;
      });
  });

  // ¿Es jefe? Muestra lo "solo jefes" (retiros, botones de la barra) y la caja completa.
  Slatt.api("GET", API + "/acceso")
    .then(function (a) {
      if (a && a.jefe) document.body.classList.add("slatt-jefe");
    })
    .catch(function () {});

  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.hoja_dia = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("hoja_dia", "view_hoja_dia_page");
      document.title = "Hoja del día - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      if (Slatt.local && Slatt.local.zona_horaria) ZONA = Slatt.local.zona_horaria;
      if (!$id("hd_dia").value) $id("hd_dia").value = hoy();
      if (!$id("hd_mes").value) $id("hd_mes").value = hoy().slice(0, 7);
      vista("dia");
    },
  };
  PosnicPro.hoja_dia_gasto = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("hoja_dia_gasto", "view_hoja_dia_gasto_page");
      document.title = "Gastos y retiros - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      $id("hd_estado").textContent = "";
      cargarMovs();
      $id("hd_monto").focus();
    },
  };
})();
