/*
 * Módulo CLIENTE EN LA VENTA (pantalla).
 *
 * Arriba de la pantalla de venta pone un recuadro grande "¿Quién compra?":
 *   - sin cliente: un buscador (nombre, DNI, celular o mail) que muestra los
 *     resultados ahí mismo, y el botón "Cliente nuevo" para cargarlo.
 *   - con cliente: su nombre en grande, DNI y celular, y "Cambiar" / "Quitar".
 * Si ya hay productos en la venta y no hay cliente, el recuadro se pone naranja.
 *
 * El cliente elegido se pasa a la venta de Posnic con PosnicPro.sales.applyCustomerPick
 * (lo mismo que hace su buscador): la venta queda guardada con ese cliente, así se
 * sabe quién compró cada producto y la garantía sale con sus datos.
 */
(function () {
  "use strict";

  var API = "slatt/cliente_venta";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  var fichas = {}; // datos de los clientes que pasaron por esta pantalla (DNI, celular)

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

  function hayProductos() {
    return !!document.querySelector(
      '#sales_new [name="addSalesLineItemQty"]',
    );
  }

  function pintarActual() {
    var caja = document.querySelector("#sales_new .cv-caja");
    if (!caja) return;
    var id = ($("#sales_new_customer_id").val() || "").trim();
    var nombre = ($("#sales_new_customer_name").val() || "").trim();
    var sinCliente = esGenerico(id) || !nombre;
    var falta = sinCliente && hayProductos();
    var clave = (sinCliente ? "-" : id + "|" + nombre) + "|" + falta;
    if (caja.getAttribute("data-clave") === clave) return;
    caja.setAttribute("data-clave", clave);
    caja.classList.toggle("cv-elegido", !sinCliente);
    caja.classList.toggle("cv-falta", falta);

    if (sinCliente) {
      // Si ya está el buscador, no se vuelve a dibujar (se perdería lo escrito).
      if (!caja.querySelector("#cv_buscar")) caja.innerHTML = htmlBuscador();
      caja.querySelector(".cv-nota").textContent = falta
        ? "Falta el cliente: cargalo para que la venta y la garantía queden a su nombre."
        : "Cargalo para que la venta y la garantía queden a su nombre.";
      return;
    }

    var f = fichas[id] || {};
    var tel = f.telefono || ($("#sales_new_customer_phone").val() || "").trim();
    var detalle = [
      f.documento
        ? "DNI " + E(f.documento)
        : f.documento === ""
          ? '<span class="cv-falta-dato">sin DNI</span>'
          : "",
      tel ? "Cel. " + E(tel) : "",
      f.email ? E(f.email) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    caja.innerHTML =
      '<div class="cv-ficha">' +
      '<div class="cv-icono"><i class="feather icon-user-check"></i></div>' +
      '<div class="cv-datos"><div class="cv-nota">Compra</div>' +
      '<div class="cv-nombre">' +
      E(nombre) +
      "</div>" +
      (detalle ? '<div class="cv-detalle">' + detalle + "</div>" : "") +
      "</div>" +
      '<button type="button" class="btn btn-outline-primary" id="cv_cambiar"><i class="feather icon-refresh-cw mr-1"></i>Cambiar</button>' +
      '<button type="button" class="btn btn-outline-danger" id="cv_quitar"><i class="feather icon-x mr-1"></i>Quitar</button>' +
      "</div>";
    if (!fichas[id]) traerFicha(id);
  }

  function htmlBuscador() {
    return (
      '<div class="cv-cab"><span class="cv-pregunta">¿Quién compra?</span>' +
      '<span class="cv-nota"></span></div>' +
      '<div class="cv-buscador">' +
      '<div class="cv-buscar-envolver">' +
      '<input class="form-control" id="cv_buscar" type="search" autocomplete="off" ' +
      'placeholder="Buscá por nombre, DNI, celular o mail">' +
      '<div class="cv-resultados" id="cv_resultados" hidden></div>' +
      "</div>" +
      '<button type="button" class="btn btn-primary cv-btn-nuevo" id="cv_btn_crear">' +
      '<i class="feather icon-user-plus mr-1"></i>Cliente nuevo</button>' +
      "</div>"
    );
  }

  // DNI y celular del cliente elegido con el buscador de Posnic o al volver a la venta.
  var pidiendo = {};
  function traerFicha(id) {
    if (pidiendo[id]) return;
    pidiendo[id] = true;
    Slatt.api("GET", API + "/" + id)
      .then(function (c) {
        if (c) fichas[id] = c;
        var caja = document.querySelector("#sales_new .cv-caja");
        if (caja) caja.removeAttribute("data-clave");
        pintarActual();
      })
      .catch(function () {
        /* sin ficha: se muestra solo el nombre */
      });
  }

  function usarCliente(c) {
    fichas[c.id] = c;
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

  /* ---------- el recuadro ---------- */
  function ponerCaja() {
    var venta = $id("sales_new");
    if (!venta || venta.querySelector(".cv-caja")) return;
    var columna = $id("items_view_hide");
    var fila = columna && columna.parentElement;
    if (!fila) return;
    var caja = document.createElement("div");
    caja.className = "cv-caja";
    fila.parentElement.insertBefore(caja, fila);
    pintarActual();
  }

  /* ---------- buscar ---------- */
  var resultados = [];
  var pedido = 0;
  var marcado = -1;
  function mostrarResultados(html) {
    var r = $id("cv_resultados");
    if (!r) return;
    r.innerHTML = html;
    r.hidden = !html;
  }
  function buscar() {
    var input = $id("cv_buscar");
    if (!input) return;
    var q = input.value.trim();
    var este = ++pedido;
    marcado = -1;
    if (!q) {
      mostrarResultados("");
      return;
    }
    Slatt.api("GET", API + "/buscar", { q: q }).then(function (lista) {
      if (este !== pedido) return;
      resultados = lista || [];
      mostrarResultados(
        resultados.length
          ? resultados
              .map(function (c, i) {
                var extra = [
                  c.documento && "DNI " + c.documento,
                  c.telefono && "Cel. " + c.telefono,
                  c.email,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  '<button type="button" class="cv-resultado" data-i="' +
                  i +
                  '"><b>' +
                  E(c.nombre_completo) +
                  "</b>" +
                  (extra ? "<br><small>" + E(extra) + "</small>" : "") +
                  "</button>"
                );
              })
              .join("") +
              '<div class="cv-vacio">¿No es ninguno? <a href="javascript:void(0)" id="cv_crear_con_texto">Cargarlo como cliente nuevo</a></div>'
          : '<div class="cv-vacio">No hay ningún cliente con "' +
              E(q) +
              '". <a href="javascript:void(0)" id="cv_crear_con_texto">Cargarlo como cliente nuevo</a></div>',
      );
    });
  }
  function marcar(i) {
    var botones = document.querySelectorAll("#cv_resultados .cv-resultado");
    if (!botones.length) return;
    marcado = Math.max(0, Math.min(botones.length - 1, i));
    for (var k = 0; k < botones.length; k++)
      botones[k].classList.toggle("cv-marcado", k === marcado);
    botones[marcado].scrollIntoView({ block: "nearest" });
  }

  /* ---------- cliente nuevo ---------- */
  function abrirCrear(conTexto) {
    $id("cv_crear_form").reset();
    $id("cv_crear_error").hidden = true;
    // Lo que escribieron en el buscador pasa al formulario.
    var q = conTexto && $id("cv_buscar") ? $id("cv_buscar").value.trim() : "";
    if (q) {
      if (/^[\d.\s-]{5,}$/.test(q)) $id("cv_dni").value = q.replace(/\D/g, "");
      else if (/@/.test(q)) $id("cv_email").value = q;
      else {
        var partes = q.split(/\s+/);
        $id("cv_nombre").value = partes.length > 1 ? partes.slice(0, -1).join(" ") : q;
        $id("cv_apellido").value = partes.length > 1 ? partes[partes.length - 1] : "";
      }
    }
    ["cv_nombre", "cv_apellido", "cv_dni", "cv_email"].forEach(function (k) {
      $id(k).dispatchEvent(new Event("input", { bubbles: true }));
    });
    mostrarResultados("");
    $id("cv_crear").hidden = false;
    $id(q && !$id("cv_nombre").value ? "cv_nombre" : $id("cv_apellido").value ? "cv_dni" : "cv_nombre").focus();
  }
  function cerrar() {
    $id("cv_crear").hidden = true;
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
      direccion: $id("cv_direccion").value,
    })
      .then(function (c) {
        cerrar();
        usarCliente(c);
        Slatt.aviso(
          "success",
          c.ya_existia
            ? "Ese DNI ya estaba cargado: se usa " + c.nombre_completo + "."
            : "Cliente cargado en la venta.",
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

  /* ---------- eventos ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (t.closest("#cv_btn_crear")) abrirCrear(true);
    else if (t.closest("#cv_crear_con_texto")) abrirCrear(true);
    else if (t.closest("#cv_quitar")) quitarCliente();
    else if (t.closest("#cv_cambiar")) {
      quitarCliente();
      var b = $id("cv_buscar");
      if (b) b.focus();
    } else if (t.closest("[data-cv-cerrar]")) cerrar();
    else if (t.classList && t.classList.contains("cv-fondo")) cerrar();
    else {
      var r = t.closest(".cv-resultado");
      if (r) {
        usarCliente(resultados[Number(r.getAttribute("data-i"))]);
        return;
      }
      if (!t.closest(".cv-buscar-envolver")) mostrarResultados("");
    }
  });
  var espera;
  document.addEventListener("input", function (e) {
    if (e.target.id !== "cv_buscar") return;
    clearTimeout(espera);
    espera = setTimeout(buscar, 200);
  });
  document.addEventListener("focusin", function (e) {
    if (e.target.id === "cv_buscar" && e.target.value.trim()) buscar();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !$id("cv_crear").hidden) {
      cerrar();
      return;
    }
    if (e.target.id !== "cv_buscar") return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      marcar(marcado + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      marcar(marcado - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (marcado >= 0 && resultados[marcado]) usarCliente(resultados[marcado]);
      else if (resultados.length === 1) usarCliente(resultados[0]);
    } else if (e.key === "Escape") {
      mostrarResultados("");
    }
  });
  $id("cv_crear_form").addEventListener("submit", guardar);

  // Posnic dibuja la venta al entrar y la limpia al terminar cada venta:
  // el recuadro se pone cuando aparece y el cliente se repinta solo.
  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) {
      ponerCaja();
      pintarActual();
      // El título de Posnic dice "New Venta" / "Nuevo Venta".
      var titulo = $id("sales-text-change");
      if (titulo && /^(New|Nuevo)$/.test(titulo.textContent.trim()))
        titulo.textContent = "Nueva";
    }
  }, 700);
})();
