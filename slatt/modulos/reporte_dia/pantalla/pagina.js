/*
 * Módulo REPORTE DEL DÍA (pantalla): #/reporte_dia
 *
 * Ventas del día, cobros por medio de pago y la diferencia de caja, en una sola
 * pantalla. Solo la ven los jefes (el administrador y los de la lista "jefes" de
 * base.json / local.json): el servidor no le da los datos a nadie más.
 *
 * Al cargar pregunta si el usuario es jefe; si lo es, pone la clase "slatt-jefe"
 * en <body> y aparecen los botones marcados "solo_jefes" en local.json -> barra.
 */
(function () {
  "use strict";

  var API = "slatt/reporte_dia";
  var ZONA = "America/Argentina/Buenos_Aires";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };

  function plata(n) {
    if (n === null || n === undefined) return "—";
    return (
      "$ " +
      Number(n).toLocaleString("es-AR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }

  function hora(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: ZONA,
    });
  }

  function hoy() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: ZONA,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }

  function mover(fecha, dias) {
    var p = fecha.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias));
    return d.toISOString().slice(0, 10);
  }

  function diferencia(n) {
    if (n === null || n === undefined) return "Sin contar";
    if (Math.abs(n) < 0.005) return "Justo";
    return (n < 0 ? "Falta " : "Sobra ") + plata(Math.abs(n));
  }

  function claseDif(n) {
    if (n === null || n === undefined || Math.abs(n) < 0.005) return "";
    return n < 0 ? "falta" : "sobra";
  }

  function aviso(texto) {
    $id("rd_contenido").hidden = true;
    $id("rd_aviso").hidden = false;
    $id("rd_aviso").textContent = texto;
  }

  function filas(lista, columnas, total) {
    if (!lista.length) {
      return '<tr><td class="rd-vacio">Nada este día.</td></tr>';
    }
    var html = lista
      .map(function (f) {
        return (
          "<tr>" +
          columnas
            .map(function (c) {
              return (
                "<td" + (c.monto ? ' class="rd-monto"' : "") + ">" + c.ver(f) + "</td>"
              );
            })
            .join("") +
          "</tr>"
        );
      })
      .join("");
    if (total) {
      html +=
        '<tr class="rd-total">' +
        total
          .map(function (t, i) {
            return (
              "<td" + (columnas[i] && columnas[i].monto ? ' class="rd-monto"' : "") + ">" + t + "</td>"
            );
          })
          .join("") +
        "</tr>";
    }
    return html;
  }

  function mostrarReporte(r) {
    $id("rd_aviso").hidden = true;
    $id("rd_contenido").hidden = false;
    $id("rd_cant").textContent = r.ventas.cantidad;
    $id("rd_total").textContent = plata(r.ventas.total);
    $id("rd_cobrado").textContent = plata(r.total_cobrado);
    $id("rd_dif").textContent =
      r.diferencia_caja === null
        ? r.cajas.length
          ? "Sin contar"
          : "Sin caja"
        : diferencia(r.diferencia_caja);
    $id("rd_dif_caja").className = "rd-numero " + claseDif(r.diferencia_caja);

    var notas = [];
    if (r.ventas.a_cuenta_corriente)
      notas.push("Quedó a cuenta corriente: " + plata(r.ventas.a_cuenta_corriente) + ".");
    if (r.ventas.devoluciones)
      notas.push("Devoluciones: " + plata(r.ventas.devoluciones) + ".");
    $id("rd_nota").textContent = notas.join(" ");

    $id("rd_cobros").innerHTML = filas(
      r.cobros,
      [
        { ver: function (c) { return E(c.medio); } },
        { monto: true, ver: function (c) { return plata(c.monto); } },
      ],
      r.cobros.length ? ["Total", plata(r.total_cobrado)] : null,
    );

    $id("rd_vendedores").innerHTML = filas(
      r.ventas.por_vendedor,
      [
        { ver: function (v) { return E(v.vendedor); } },
        { ver: function (v) { return v.ventas + (v.ventas === 1 ? " venta" : " ventas"); } },
        { monto: true, ver: function (v) { return plata(v.total); } },
      ],
    );

    $id("rd_cajas").innerHTML = r.cajas.length
      ? r.cajas
          .map(function (c) {
            var dif =
              c.diferencia === null
                ? "Sin contar"
                : '<span class="rd-' + (claseDif(c.diferencia) || "justo") + '">' +
                  diferencia(c.diferencia) + "</span>";
            return (
              '<div class="rd-caja"><div class="rd-caja-cab">' +
              E(c.caja) +
              "<span>" +
              E(c.estado) +
              (c.usuario ? " · " + E(c.usuario) : "") +
              " · abrió " +
              E(hora(c.abrio)) +
              (c.cerro ? " · cerró " + E(hora(c.cerro)) : "") +
              '</span></div><table class="rd-tabla">' +
              "<tr><td>Apertura</td><td class=\"rd-monto\">" + plata(c.apertura) + "</td></tr>" +
              "<tr><td>Ventas en efectivo</td><td class=\"rd-monto\">" + plata(c.ventas_efectivo) + "</td></tr>" +
              (c.ingresos ? "<tr><td>Ingresos de efectivo</td><td class=\"rd-monto\">" + plata(c.ingresos) + "</td></tr>" : "") +
              (c.retiros ? "<tr><td>Retiros de efectivo</td><td class=\"rd-monto\">- " + plata(c.retiros) + "</td></tr>" : "") +
              "<tr class=\"rd-total\"><td>Tendría que haber</td><td class=\"rd-monto\">" + plata(c.esperado) + "</td></tr>" +
              "<tr><td>Contado</td><td class=\"rd-monto\">" + plata(c.contado) + "</td></tr>" +
              "<tr><td>Diferencia</td><td class=\"rd-monto\">" + dif + "</td></tr>" +
              "</table></div>"
            );
          })
          .join("")
      : '<div class="rd-nota">Este día no se abrió ninguna caja.</div>';
  }

  function cargar() {
    var fecha = $id("rd_dia").value || hoy();
    aviso("Cargando…");
    Slatt.api("GET", API, { fecha: fecha })
      .then(mostrarReporte)
      .catch(function (err) {
        aviso(err.status === 403 ? "Este reporte es solo para los jefes." : err.message);
      });
  }

  $id("rd_dia").addEventListener("change", cargar);
  $id("rd_antes").addEventListener("click", function () {
    $id("rd_dia").value = mover($id("rd_dia").value || hoy(), -1);
    cargar();
  });
  $id("rd_despues").addEventListener("click", function () {
    $id("rd_dia").value = mover($id("rd_dia").value || hoy(), 1);
    cargar();
  });
  $id("rd_hoy").addEventListener("click", function () {
    $id("rd_dia").value = hoy();
    cargar();
  });
  $id("rd_imprimir").addEventListener("click", function () {
    window.print();
  });

  // ¿Es jefe? Muestra los botones "solo_jefes" de la barra.
  Slatt.api("GET", API + "/acceso")
    .then(function (a) {
      if (a && a.jefe) document.body.classList.add("slatt-jefe");
    })
    .catch(function () {});

  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.reporte_dia = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("reporte_dia", "view_reporte_dia_page");
      document.title =
        "Reporte del día - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      if (Slatt.local && Slatt.local.zona_horaria) ZONA = Slatt.local.zona_horaria;
      if (!$id("rd_dia").value) $id("rd_dia").value = hoy();
      cargar();
    },
  };
})();
