/*
 * Módulo MEJORAS Y QUEJAS (pantalla): #/mejoras
 *
 * Cualquier empleado escribe y envía. Ve lo que mandó él.
 * El administrador ve además todo lo que mandaron los empleados de su comercio
 * y lo marca como visto o resuelto.
 */
(function () {
  "use strict";

  var API = "slatt/mejoras";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };

  function esAdmin() {
    var t = (window.PosnicPro && PosnicPro.local.get("usertype")) || "";
    return t === "super_admin" || t === "admin";
  }

  function fechaHora(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Argentina/Buenos_Aires",
    });
  }

  function tarjeta(m, conAcciones) {
    var html =
      '<div class="mq-msj est-' +
      E(m.estado) +
      '"><div class="mq-msj-cab">' +
      (conAcciones ? "<b>" + E(m.usuario || "Sin nombre") + "</b>" : "") +
      "<span>" +
      E(fechaHora(m.fecha)) +
      "</span>" +
      '<span class="mq-estado">' +
      E(m.estado) +
      "</span></div>" +
      '<div class="mq-msj-texto">' +
      E(m.texto) +
      "</div>";
    if (conAcciones) {
      html += '<div class="mq-acciones">';
      ["Vista", "Resuelta", "Nueva"].forEach(function (e) {
        if (e === m.estado) return;
        var texto =
          e === "Vista"
            ? "Marcar visto"
            : e === "Resuelta"
              ? "Marcar resuelto"
              : "Volver a nuevo";
        html +=
          '<button type="button" class="btn btn-sm btn-outline-secondary" data-mq-id="' +
          E(m.id) +
          '" data-mq-estado="' +
          e +
          '">' +
          texto +
          "</button>";
      });
      html += "</div>";
    }
    return html + "</div>";
  }

  function cargarMias() {
    Slatt.api("GET", API + "/mias").then(function (lista) {
      lista = lista || [];
      $id("mq_mias_caja").hidden = !lista.length || esAdmin();
      $id("mq_mias").innerHTML = lista
        .map(function (m) {
          return tarjeta(m, false);
        })
        .join("");
    });
  }

  function cargarTodas() {
    if (!esAdmin()) {
      $id("mq_admin_caja").hidden = true;
      return;
    }
    $id("mq_admin_caja").hidden = false;
    var estado = $id("mq_filtro").value;
    Slatt.api("GET", API, estado ? { estado: estado } : undefined).then(
      function (lista) {
        lista = lista || [];
        $id("mq_lista").innerHTML = lista.length
          ? lista
              .map(function (m) {
                return tarjeta(m, true);
              })
              .join("")
          : '<div class="mq-vacio">Todavía no hay mensajes.</div>';
      },
    );
  }

  function contar() {
    $id("mq_contador").textContent = $id("mq_texto").value.length + " / 2000";
  }

  $id("mq_texto").addEventListener("input", contar);

  $id("mq_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var texto = $id("mq_texto").value.trim();
    if (!texto) {
      Slatt.aviso("error", "Escribí algo antes de enviar.");
      $id("mq_texto").focus();
      return;
    }
    var boton = $id("mq_enviar");
    boton.disabled = true;
    Slatt.api("POST", API, { texto: texto })
      .then(function () {
        $id("mq_texto").value = "";
        contar();
        Slatt.aviso("success", "¡Gracias! Ya le llegó al dueño.");
        cargarMias();
        cargarTodas();
      })
      .catch(function (err) {
        Slatt.aviso("error", err.message);
      })
      .then(function () {
        boton.disabled = false;
      });
  });

  $id("mq_filtro").addEventListener("change", cargarTodas);

  $id("mq_lista").addEventListener("click", function (e) {
    var b = e.target.closest("[data-mq-id]");
    if (!b) return;
    b.disabled = true;
    Slatt.api("PUT", API + "/" + b.getAttribute("data-mq-id"), {
      estado: b.getAttribute("data-mq-estado"),
    })
      .then(cargarTodas)
      .catch(function (err) {
        b.disabled = false;
        Slatt.aviso("error", err.message);
      });
  });

  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.mejoras = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("mejoras", "view_mejoras_page");
      document.title =
        "Mejoras y quejas - " +
        (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      contar();
      cargarMias();
      cargarTodas();
    },
  };

  Slatt.registrarModulo({
    nombre: "mejoras",
    menu: { texto: "Mejoras y quejas", icono: "message-circle" },
  });
})();
