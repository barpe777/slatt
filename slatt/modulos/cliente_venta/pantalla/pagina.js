/*
 * Módulo CLIENTE EN LA VENTA (pantalla).
 *
 * Arriba de la pantalla de venta pone una barra con el cliente de la venta y dos
 * botones: "Crear cliente" y "Asociar cliente". El cliente elegido se pasa a la
 * venta de Posnic con PosnicPro.sales.applyCustomerPick (lo mismo que hace su buscador),
 * así la cuenta corriente y el resto siguen funcionando igual.
 */
(function () {
  "use strict";

  var API = "slatt/cliente_venta";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var tipos = [];
  var tipoPorId = {}; // tipo de consumidor de los clientes que pasaron por esta pantalla

  /* ---------- cliente actual de la venta ---------- */
  function esGenerico(id) {
    if (!id) return true;
    try {
      var def = JSON.parse(PosnicPro.local.get("defaultcustomer") || "{}");
      return !!(
        def &&
        def.customer_id &&
        String(def.customer_id) === String(id)
      );
    } catch (e) {
      return false;
    }
  }

  function pintarActual() {
    var cont = document.querySelector(".cv-barra .cv-actual");
    if (!cont) return;
    var id = ($("#sales_new_customer_id").val() || "").trim();
    var nombre = ($("#sales_new_customer_name").val() || "").trim();
    var clave = id + "|" + nombre;
    if (cont.getAttribute("data-clave") === clave) return;
    cont.setAttribute("data-clave", clave);
    if (esGenerico(id)) {
      cont.innerHTML =
        'Cliente: <span class="cv-sin">sin cliente (consumidor final)</span>';
      return;
    }
    var tipo = tipoPorId[id];
    cont.innerHTML =
      "Cliente: <b>" +
      Slatt.escapar(nombre) +
      "</b>" +
      (tipo ? '<span class="cv-tipo">' + Slatt.escapar(tipo) + "</span>" : "") +
      '<a href="javascript:void(0)" class="cv-quitar" id="cv_quitar">quitar</a>';
  }

  function usarCliente(c) {
    tipoPorId[c.id] = c.tipo_consumidor;
    PosnicPro.sales.applyCustomerPick(c.posnic);
    pintarActual();
  }

  function quitarCliente() {
    $("#sales_new_customer_id").val("");
    $("#sales_new_customer_name").val("");
    if (PosnicPro.sales.ensureCustomer) PosnicPro.sales.ensureCustomer();
    if (PosnicPro.sales.refreshCustomerAccount)
      PosnicPro.sales.refreshCustomerAccount();
    pintarActual();
  }

  /* ---------- la barra ---------- */
  function ponerBarra() {
    var venta = $id("sales_new");
    if (!venta || venta.querySelector(".cv-barra")) return;
    var columna = $id("items_view_hide");
    var fila = columna && columna.parentElement;
    if (!fila) return;
    var barra = document.createElement("div");
    barra.className = "cv-barra";
    barra.innerHTML =
      '<div class="cv-actual"></div>' +
      '<button type="button" class="btn btn-primary btn-sm" id="cv_btn_crear"><i class="feather icon-user-plus mr-1"></i>Crear cliente</button>' +
      '<button type="button" class="btn btn-outline-primary btn-sm" id="cv_btn_asociar"><i class="feather icon-search mr-1"></i>Asociar cliente</button>';
    fila.parentElement.insertBefore(barra, fila);
    pintarActual();
  }

  /* ---------- ventanas ---------- */
  function abrir(id) {
    $id(id).hidden = false;
  }
  function cerrar() {
    $id("cv_crear").hidden = true;
    $id("cv_asociar").hidden = true;
  }

  function abrirCrear() {
    $id("cv_crear_form").reset();
    $id("cv_tipo").innerHTML = tipos
      .map(function (t) {
        return (
          '<option value="' +
          Slatt.escapar(t) +
          '">' +
          Slatt.escapar(t) +
          "</option>"
        );
      })
      .join("");
    $id("cv_crear_error").hidden = true;
    abrir("cv_crear");
    $id("cv_nombre").focus();
  }

  function guardar(e) {
    e.preventDefault();
    var boton = $id("cv_guardar");
    boton.disabled = true;
    $id("cv_crear_error").hidden = true;
    Slatt.api("POST", API, {
      nombre: $id("cv_nombre").value,
      apellido: $id("cv_apellido").value,
      dni: $id("cv_dni").value,
      telefono: $id("cv_telefono").value,
      email: $id("cv_email").value,
      tipo_consumidor: $id("cv_tipo").value,
    })
      .then(function (c) {
        cerrar();
        usarCliente(c);
        Slatt.aviso(
          "success",
          c.ya_existia
            ? "Ese DNI ya estaba cargado: se usa " + c.nombre_completo + "."
            : "Cliente creado.",
        );
      })
      .catch(function (err) {
        $id("cv_crear_error").textContent = err.message;
        $id("cv_crear_error").hidden = false;
      })
      .then(function () {
        boton.disabled = false;
      });
  }

  var resultados = [];
  var pedido = 0;
  function abrirAsociar() {
    $id("cv_buscar").value = "";
    $id("cv_resultados").innerHTML =
      '<div class="cv-vacio">Escribí para buscar.</div>';
    abrir("cv_asociar");
    $id("cv_buscar").focus();
  }
  function buscar() {
    var q = $id("cv_buscar").value.trim();
    var este = ++pedido;
    if (!q) {
      $id("cv_resultados").innerHTML =
        '<div class="cv-vacio">Escribí para buscar.</div>';
      return;
    }
    Slatt.api("GET", API + "/buscar", { q: q }).then(function (lista) {
      if (este !== pedido) return;
      resultados = lista || [];
      $id("cv_resultados").innerHTML = resultados.length
        ? resultados
            .map(function (c, i) {
              var extra = [
                c.documento && "DNI " + c.documento,
                c.telefono,
                c.email,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                '<button type="button" class="cv-resultado" data-i="' +
                i +
                '"><b>' +
                Slatt.escapar(c.nombre_completo) +
                "</b> <small>" +
                Slatt.escapar(c.tipo_consumidor) +
                "</small><br><small>" +
                Slatt.escapar(extra) +
                "</small></button>"
              );
            })
            .join("")
        : '<div class="cv-vacio">No hay clientes con eso. Podés crearlo con "Crear cliente".</div>';
    });
  }

  /* ---------- eventos ---------- */
  document.addEventListener("click", function (e) {
    if (e.target.closest("#cv_btn_crear")) abrirCrear();
    else if (e.target.closest("#cv_btn_asociar")) abrirAsociar();
    else if (e.target.closest("#cv_quitar")) quitarCliente();
    else if (e.target.closest("[data-cv-cerrar]")) cerrar();
    else if (e.target.classList && e.target.classList.contains("cv-fondo"))
      cerrar();
    else {
      var r = e.target.closest(".cv-resultado");
      if (r) {
        cerrar();
        usarCliente(resultados[Number(r.getAttribute("data-i"))]);
      }
    }
  });
  document.addEventListener("keydown", function (e) {
    if (
      e.key === "Escape" &&
      (!$id("cv_crear").hidden || !$id("cv_asociar").hidden)
    )
      cerrar();
  });
  $id("cv_crear_form").addEventListener("submit", guardar);
  var espera;
  $id("cv_buscar").addEventListener("input", function () {
    clearTimeout(espera);
    espera = setTimeout(buscar, 200);
  });

  Slatt.api("GET", API + "/tipos").then(function (t) {
    tipos = t || [];
  });

  // Posnic dibuja la venta al entrar y la limpia al terminar cada venta:
  // la barra se pone cuando aparece y el cliente se repinta solo.
  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) {
      ponerBarra();
      pintarActual();
      // El título de Posnic dice "New Venta" / "Nuevo Venta".
      var titulo = $id("sales-text-change");
      if (titulo && /^(New|Nuevo)$/.test(titulo.textContent.trim()))
        titulo.textContent = "Nueva";
    }
  }, 700);
})();
