/*
 * Módulo DATOS DE LA VENTA (pantallas).
 *
 * 1. En el cobro, debajo de la forma de pago: factura A o B con los datos del comprador
 *    y el N° de serie de cada vehículo. Si en la venta hay un vehículo (local.json ->
 *    datos_venta.vehiculos) es obligatorio: sin eso no guarda. Si no, es opcional.
 * 2. Al guardar: el cliente se asocia a la venta y la garantía se hace sola.
 * 3. #/para_facturar (jefes): los datos listos para copiar en ARCA.
 */
(function () {
  "use strict";

  var API = "slatt/datos_venta";
  var PENDIENTES = "slatt_datos_venta_pendientes";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  var digitos = function (s) {
    return String(s || "").replace(/\D/g, "");
  };
  var parejo = function (s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  };

  var vehiculos = null; // categorías que llevan garantía
  var condiciones = { A: [], B: [] };
  Slatt.api("GET", API + "/config")
    .then(function (c) {
      vehiculos = (c.vehiculos || []).map(parejo);
      condiciones = c.condiciones;
    })
    .catch(function (e) {
      Slatt.aviso("error", "No pude preparar los datos de la venta: " + e.message);
    });

  /* ------------------------------------------------ qué hay en la venta */
  function renglones() {
    var filas = [];
    document.querySelectorAll('#sales_new_items_table [id^="addSalesLineItemId_"]').forEach(function (el) {
      var k = el.id.slice("addSalesLineItemId_".length);
      var txt = function (pref) {
        var x = $id(pref + k);
        return x ? x.textContent.trim() : "";
      };
      var cant = $id("touchsale_item_qty" + k);
      filas.push({
        producto_id: el.getAttribute("data-product-id") || el.textContent.trim(),
        nombre: txt("addSalesLineItemName_"),
        categoria: txt("saleCategoryName_"),
        cantidad: Math.min(Math.max(Math.round(parseFloat(cant && cant.value) || 1), 1), 50),
      });
    });
    return filas;
  }
  function losVehiculos() {
    return renglones().filter(function (r) {
      return vehiculos && vehiculos.indexOf(parejo(r.categoria)) >= 0;
    });
  }

  /* ------------------------------------------------------- formulario */
  var tipo = "B";
  var abierto = false; // en una venta sin vehículos, si quisieron cargar los datos igual
  var clienteUsado = ""; // id del cliente con el que ya se completó

  function campo(id, texto, opciones) {
    opciones = opciones || {};
    return (
      '<div class="dv-campo' + (opciones.clase ? " " + opciones.clase : "") + '"><label for="' + id + '">' +
      E(texto) + (opciones.falta ? " <b>*</b>" : "") + "</label>" +
      (opciones.html ||
        '<input class="form-control" id="' + id + '" autocomplete="off" maxlength="' + (opciones.max || 100) + '"' +
          (opciones.teclado ? ' inputmode="' + opciones.teclado + '"' : "") + " />") +
      "</div>"
    );
  }

  function armar() {
    var formas = $id("payment_id");
    var tender = $id("tenderpage");
    if (!formas || !tender || $id("dv_caja")) return;
    var div = document.createElement("div");
    div.className = "dv-caja";
    div.id = "dv_caja";
    div.innerHTML =
      '<div class="dv-cab"><span class="dv-titulo">Datos para la factura y la garantía</span>' +
      '<span class="dv-nota" id="dv_nota"></span></div>' +
      '<button type="button" class="btn btn-link dv-abrir" id="dv_abrir">Cargar los datos (opcional)</button>' +
      '<div class="dv-cuerpo" id="dv_cuerpo">' +
      '<div class="dv-tipos">' +
      '<button type="button" class="dv-tipo" data-dv-tipo="B">Factura B<small>consumidor final</small></button>' +
      '<button type="button" class="dv-tipo" data-dv-tipo="A">Factura A<small>inscripto o monotributista</small></button>' +
      "</div>" +
      '<div class="dv-campos">' +
      campo("dv_documento_tipo", "Documento", {
        clase: "dv-solo-b",
        html:
          '<select class="form-control" id="dv_documento_tipo"><option value="DNI">DNI</option>' +
          '<option value="CUIT">CUIT / CUIL</option><option value="Pasaporte">Pasaporte</option></select>',
      }) +
      campo("dv_documento", "Número", { falta: true, max: 20 }) +
      campo("dv_condicion", "Condición frente al IVA", {
        falta: true,
        clase: "dv-condicion",
        html: '<select class="form-control" id="dv_condicion"></select>',
      }) +
      '<div class="dv-encontrado" id="dv_encontrado" hidden></div>' +
      campo("dv_razon", "Razón social", { falta: true, max: 120, clase: "dv-solo-a dv-ancho" }) +
      campo("dv_nombre", "Nombre", { falta: true, max: 60, clase: "dv-solo-b" }) +
      campo("dv_apellido", "Apellido", { falta: true, max: 60, clase: "dv-solo-b" }) +
      campo("dv_celular", "Celular", { max: 30, teclado: "tel" }) +
      campo("dv_email", "Mail", { max: 100, teclado: "email" }) +
      campo("dv_domicilio", "Domicilio", { max: 150, clase: "dv-ancho" }) +
      "</div>" +
      '<div class="dv-series" id="dv_series" hidden></div>' +
      "</div>" +
      '<div class="dv-error" id="dv_error" role="alert" hidden></div>';
    // Después de la casilla "Se lleva después", si está.
    var antes = tender.querySelector(".cv-reserva") || formas;
    antes.parentNode.insertBefore(div, antes.nextSibling);
    elegirTipo("B");
  }

  function elegirTipo(t) {
    tipo = t;
    document.querySelectorAll("#dv_caja [data-dv-tipo]").forEach(function (b) {
      b.classList.toggle("activo", b.getAttribute("data-dv-tipo") === t);
    });
    document.querySelectorAll("#dv_caja .dv-solo-a").forEach(function (x) {
      x.hidden = t !== "A";
    });
    document.querySelectorAll("#dv_caja .dv-solo-b").forEach(function (x) {
      x.hidden = t !== "B";
    });
    var sel = $id("dv_condicion");
    sel.innerHTML =
      (t === "A" ? '<option value="">Elegir…</option>' : "") +
      condiciones[t]
        .map(function (c) {
          return "<option>" + E(c) + "</option>";
        })
        .join("");
    segunDocumento();
    error("");
  }
  function documentoTipo() {
    return tipo === "A" ? "CUIT" : $id("dv_documento_tipo").value;
  }
  function segunDocumento() {
    var d = documentoTipo();
    $id("dv_documento").previousElementSibling.innerHTML =
      (tipo === "A" ? "CUIT" : "N° de " + E(d)) + " <b>*</b>";
    $id("dv_documento").setAttribute("inputmode", d === "Pasaporte" ? "text" : "numeric");
    // En la B solo hace falta aclarar la condición si es un CUIT (puede ser exento).
    document.querySelector("#dv_caja .dv-condicion").hidden = tipo === "B" && d !== "CUIT";
  }

  /* Muestra lo que corresponde a lo que hay en la venta. */
  function pintar() {
    var caja = $id("dv_caja");
    if (!caja) return;
    if (!condiciones[tipo].length) return;
    if (!$id("dv_condicion").options.length || (tipo === "A" && $id("dv_condicion").options.length < 2)) elegirTipo(tipo);
    var lista = losVehiculos();
    var obligatorio = lista.length > 0;
    $id("dv_nota").textContent = obligatorio ? "Obligatorio: la venta lleva garantía" : "";
    $id("dv_abrir").hidden = obligatorio;
    $id("dv_abrir").textContent = abierto ? "No cargar datos" : "Cargar los datos (opcional)";
    $id("dv_cuerpo").hidden = !obligatorio && !abierto;
    pintarSeries(lista);
    completarConCliente();
  }

  function pintarSeries(lista) {
    var cont = $id("dv_series");
    var clave = lista
      .map(function (v) {
        return v.producto_id + "x" + v.cantidad;
      })
      .join("|");
    if (cont.getAttribute("data-clave") === clave) return;
    // Lo ya escrito se conserva si cambia la cantidad.
    var escrito = {};
    cont.querySelectorAll("input").forEach(function (i) {
      escrito[i.getAttribute("data-producto") + "-" + i.getAttribute("data-unidad")] = i.value;
    });
    cont.setAttribute("data-clave", clave);
    cont.hidden = !lista.length;
    var n = 0;
    cont.innerHTML = lista
      .map(function (v) {
        var html = "";
        for (var u = 0; u < v.cantidad; u++) {
          var id = "dv_serie_" + n++;
          html +=
            '<div class="dv-campo"><label for="' + id + '">N° de serie · ' + E(v.nombre) +
            (v.cantidad > 1 ? " (" + (u + 1) + " de " + v.cantidad + ")" : "") + "</label>" +
            '<input class="form-control" id="' + id + '" maxlength="60" autocomplete="off" data-producto="' +
            E(v.producto_id) + '" data-unidad="' + u + '" value="' + E(escrito[v.producto_id + "-" + u] || "") + '" /></div>';
        }
        return html;
      })
      .join("");
  }

  function poner(id, valor) {
    if (valor) $id(id).value = valor;
  }
  function completar(c) {
    var doc = digitos(c.documento);
    var esCuit = doc.length === 11;
    if (esCuit && condiciones.A.indexOf(c.tipo_consumidor) >= 0) {
      elegirTipo("A");
      poner("dv_razon", c.razon_social || c.nombre_completo);
      $id("dv_condicion").value = c.tipo_consumidor;
    } else {
      elegirTipo("B");
      if (c.documento)
        $id("dv_documento_tipo").value = esCuit ? "CUIT" : /[a-z]/i.test(c.documento) ? "Pasaporte" : "DNI";
      segunDocumento();
      if (condiciones.B.indexOf(c.tipo_consumidor) >= 0) $id("dv_condicion").value = c.tipo_consumidor;
      var partes = String(c.nombre_completo || "").trim().split(/\s+/);
      poner("dv_nombre", c.nombre || (partes.length > 1 ? partes.slice(0, -1).join(" ") : partes[0]));
      poner("dv_apellido", c.apellido || (partes.length > 1 ? partes[partes.length - 1] : ""));
    }
    poner("dv_documento", c.documento);
    poner("dv_celular", c.telefono);
    poner("dv_email", c.email);
    poner("dv_domicilio", c.direccion);
  }

  /* El cliente elegido arriba, en "¿Quién compra?", completa el formulario. */
  function clienteElegido() {
    var id = String($("#sales_new_customer_id").val() || "").trim();
    if (!id) return "";
    try {
      var def = JSON.parse(PosnicPro.local.get("defaultcustomer") || "{}");
      if (def && String(def.customer_id) === id) return "";
    } catch (e) {
      /* sin genérico */
    }
    return id;
  }
  function completarConCliente() {
    var id = clienteElegido();
    if (id === clienteUsado) return;
    var habia = clienteUsado;
    clienteUsado = id;
    if (habia) vaciarPersona(); // cambiaron de cliente: no se mezclan los datos
    if (!id) return;
    Slatt.api("GET", "slatt/cliente_venta/" + id)
      .then(function (c) {
        if (c && clienteUsado === id) completar(c);
      })
      .catch(function () {
        /* se carga a mano */
      });
  }

  function vaciarPersona() {
    ["dv_documento", "dv_razon", "dv_nombre", "dv_apellido", "dv_celular", "dv_email", "dv_domicilio"].forEach(function (i) {
      if ($id(i)) $id(i).value = "";
    });
    if ($id("dv_encontrado")) $id("dv_encontrado").hidden = true;
    if ($id("dv_documento_tipo")) $id("dv_documento_tipo").value = "DNI";
  }
  function vaciar() {
    vaciarPersona();
    abierto = false;
    clienteUsado = "";
    var s = $id("dv_series");
    if (s) {
      s.innerHTML = "";
      s.removeAttribute("data-clave");
    }
    if ($id("dv_caja")) elegirTipo("B");
  }

  function error(texto, id) {
    var e = $id("dv_error");
    if (!e) return;
    document.querySelectorAll("#dv_caja .dv-mal").forEach(function (x) {
      x.classList.remove("dv-mal");
    });
    e.textContent = texto || "";
    e.hidden = !texto;
    var c = texto && id && $id(id);
    if (c) {
      c.closest(".dv-campo").classList.add("dv-mal");
      c.focus();
      c.scrollIntoView({ block: "center" });
    }
  }

  function cuitValido(v) {
    var d = digitos(v);
    if (d.length !== 11) return false;
    var suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce(function (a, p, i) {
      return a + p * Number(d[i]);
    }, 0);
    var resto = 11 - (suma % 11);
    return (resto === 11 ? 0 : resto === 10 ? 9 : resto) === Number(d[10]);
  }

  function leer() {
    var v = function (id) {
      return $id(id).value.trim();
    };
    return {
      tipo: tipo,
      documento_tipo: documentoTipo(),
      documento: v("dv_documento"),
      condicion_iva: tipo === "B" && documentoTipo() !== "CUIT" ? "Consumidor final" : v("dv_condicion"),
      razon_social: v("dv_razon"),
      nombre: v("dv_nombre"),
      apellido: v("dv_apellido"),
      celular: v("dv_celular"),
      email: v("dv_email"),
      domicilio: v("dv_domicilio"),
    };
  }
  /* El primer problema: [texto, campo]. Lo mismo que revisa el servidor. */
  function problema(d) {
    if (d.documento_tipo === "CUIT" && !cuitValido(d.documento))
      return [d.documento ? "El CUIT no es válido: revisá los 11 números." : "Falta el CUIT.", "dv_documento"];
    if (d.documento_tipo === "DNI" && !/^\d{7,8}$/.test(digitos(d.documento)))
      return [d.documento ? "El DNI tiene que tener 7 u 8 números." : "Falta el DNI.", "dv_documento"];
    if (d.documento_tipo === "Pasaporte" && d.documento.replace(/[^a-z0-9]/gi, "").length < 5)
      return ["Falta el número de pasaporte.", "dv_documento"];
    if (tipo === "A" && !d.condicion_iva) return ["Elegí si es responsable inscripto o monotributista.", "dv_condicion"];
    if (tipo === "A" && !d.razon_social) return ["Falta la razón social.", "dv_razon"];
    if (tipo === "B" && !d.nombre) return ["Falta el nombre.", "dv_nombre"];
    if (tipo === "B" && !d.apellido) return ["Falta el apellido.", "dv_apellido"];
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return ["El mail no es válido.", "dv_email"];
    return null;
  }

  /* DNI o CUIT ya cargado: se completan los datos de ese cliente. */
  function buscarDocumento() {
    var doc = $id("dv_documento").value.trim();
    var cartel = $id("dv_encontrado");
    cartel.hidden = true;
    if (doc.replace(/[^a-z0-9]/gi, "").length < 7) return;
    Slatt.api("GET", API + "/documento", { doc: doc })
      .then(function (c) {
        if (!c || $id("dv_documento").value.trim() !== doc) return;
        completar(c);
        cartel.textContent = "Ya es cliente: " + c.nombre_completo;
        cartel.hidden = false;
      })
      .catch(function () {
        /* se carga a mano */
      });
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-dv-tipo]");
    if (t) return elegirTipo(t.getAttribute("data-dv-tipo"));
    if (e.target.id === "dv_abrir") {
      abierto = !abierto;
      if (!abierto) vaciarPersona();
      error("");
      pintar();
    }
  });
  document.addEventListener("change", function (e) {
    if (e.target.id === "dv_documento_tipo") segunDocumento();
    if (e.target.id === "dv_documento") buscarDocumento();
  });
  document.addEventListener("input", function (e) {
    if (e.target.closest && e.target.closest("#dv_caja")) error("");
  });

  /* ------------------------------------------------------ al guardar */
  var paraGuardar = null; // lo cargado, a la espera de que Posnic confirme la venta

  function asociarCliente(p) {
    $("#sales_new_customer_id").val(p.id);
    $("#sales_new_customer_name").val(p.name);
    $("#sales_new_customer_address").val(p.address);
    $("#sales_new_customer_phone").val(p.phone);
    $("#sales_new_customer_email").val(p.email);
    $("#sales_new_customer_state").val(p.state);
    $("#sales_new_customer_country").val(p.country);
    $("#sales_new_customer_gst_type").val(p.gst_type);
    $("#sales_new_customer_gst_number").val(p.gst_number);
    // sales_new_customer_partial_balance no se toca: dice si esta venta es un pago parcial.
    clienteUsado = p.id;
  }

  /* Antes de que Posnic guarde la venta: revisa los datos y le pone el cliente. */
  function engancharCobro() {
    var s = window.PosnicPro && PosnicPro.sales;
    if (!s || !s.addSale || !s.addSale.cartOrderSubmit || s.addSale.cartOrderSubmit._slattDatos) return;
    var original = s.addSale.cartOrderSubmit;
    var preparando = false;
    var envuelto = function () {
      var yo = this;
      var args = arguments;
      var seguir = function () {
        return original.apply(yo, args);
      };
      // Solo ventas nuevas: editar, devolver o cobrar una vieja no pide nada.
      if (s.paymentOnlyMode || s.SaleAction !== "add" || s.saleProcess === "KOT" || !$id("dv_caja")) return seguir();
      if (preparando) return false;
      paraGuardar = null;
      if (vehiculos === null) {
        Slatt.aviso("error", "Todavía no se cargaron los datos de la venta. Probá de nuevo en un momento.");
        return false;
      }
      pintar();
      if (!losVehiculos().length && !abierto) return seguir();
      var datos = leer();
      var mal = problema(datos);
      if (mal) {
        error(mal[0], mal[1]);
        Slatt.aviso("error", mal[0]);
        return false;
      }
      var porProducto = {};
      document.querySelectorAll("#dv_series input").forEach(function (i) {
        var p = i.getAttribute("data-producto");
        (porProducto[p] = porProducto[p] || []).push(i.value.trim());
      });
      var persona = $id("vs_persona");
      var casilla = $id("cv_reservar");
      var carga = {
        datos: datos,
        series: Object.keys(porProducto).map(function (p) {
          return { producto_id: p, series: porProducto[p] };
        }),
        se_lleva_despues: !!(casilla && casilla.checked),
        vendedor: persona && persona.selectedIndex >= 0 ? persona.options[persona.selectedIndex].text : "",
      };
      preparando = true;
      $("#save_btn").prop("disabled", true);
      Slatt.api("POST", API + "/cliente", { datos: datos, cliente_id: clienteElegido() || null })
        .then(function (c) {
          asociarCliente(c.posnic);
          paraGuardar = carga;
          preparando = false;
          $("#save_btn").prop("disabled", false);
          seguir();
        })
        .catch(function (e) {
          preparando = false;
          $("#save_btn").prop("disabled", false);
          error(e.message);
        });
      return false;
    };
    envuelto._slattDatos = true;
    s.addSale.cartOrderSubmit = envuelto;
  }

  /* Lo que falta mandar queda anotado en el navegador: si se corta internet justo
     después de la venta, se manda solo más tarde y no se pierden los datos. */
  function pendientes() {
    try {
      return JSON.parse(localStorage.getItem(PENDIENTES) || "[]");
    } catch (e) {
      return [];
    }
  }
  function dejarPendientes(l) {
    try {
      if (l.length) localStorage.setItem(PENDIENTES, JSON.stringify(l));
      else localStorage.removeItem(PENDIENTES);
    } catch (e) {
      /* sin lugar: se intenta igual ahora */
    }
  }
  function sacarPendiente(id) {
    dejarPendientes(
      pendientes().filter(function (p) {
        return p.venta_id !== id;
      }),
    );
  }
  function mandar(carga) {
    return Slatt.api("POST", API + "/guardar", carga).then(
      function (r) {
        sacarPendiente(carga.venta_id);
        return r;
      },
      function (e) {
        // Rechazada por el servidor (no por un corte): reintentar no sirve.
        if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429)
          sacarPendiente(carga.venta_id);
        throw e;
      },
    );
  }
  function reintentar() {
    pendientes().forEach(function (carga) {
      mandar(carga).catch(function () {
        /* queda para la próxima */
      });
    });
  }
  setTimeout(reintentar, 5000);
  setInterval(reintentar, 120000);

  $(document).ajaxSuccess(function (ev, xhr, opciones) {
    if (!opciones || !/^POST$/i.test(opciones.type || opciones.method || "")) return;
    if (!/(^|\/)sales(\?|$)/.test(opciones.url || "")) return;
    var r = xhr && xhr.responseJSON;
    var id = r && r.type === "success" && r.data && r.data.sales_id;
    if (!id) return;
    var carga = paraGuardar;
    paraGuardar = null;
    vaciar();
    botonesGarantia([]); // saca los de la venta anterior
    if (!carga) return;
    carga.venta_id = String(id);
    dejarPendientes(pendientes().concat([carga]));
    mandar(carga)
      .then(function (g) {
        botonesGarantia((g && g.garantias) || []);
      })
      .catch(function (e) {
        var sola = pendientes().some(function (p) {
          return p.venta_id === carga.venta_id;
        });
        // Se va a hacer sola: sin el botón a mano, para que no quede repetida.
        if (sola && $id("slatt_btn_garantia_fin")) $id("slatt_btn_garantia_fin").style.display = "none";
        Slatt.aviso(
          "error",
          sola
            ? "La venta se guardó. La garantía y los datos de la factura se guardan solos cuando vuelva la conexión."
            : "La venta se guardó, pero no la garantía ni los datos de la factura: " + e.message,
        );
      });
  });

  /* En el cartel de venta terminada: imprimir la garantía que se hizo sola. */
  function botonesGarantia(lista) {
    document.querySelectorAll("#newsalespage .dv-garantia").forEach(function (x) {
      x.remove();
    });
    var aMano = $id("slatt_btn_garantia_fin");
    if (aMano) aMano.style.display = lista.length ? "none" : "";
    var acciones = document.querySelector("#newsalespage .sale-done-actions");
    var imprimir = acciones && acciones.querySelector(".sale-done-print");
    if (!imprimir) return;
    lista.forEach(function (g) {
      var a = document.createElement("a");
      a.className = "btn btn-success btn-block dv-garantia";
      a.target = "_blank";
      a.rel = "noopener";
      a.href = "/slatt/modulos/garantias/certificado.html?id=" + encodeURIComponent(g.id);
      a.innerHTML =
        '<i class="feather icon-shield mr-2"></i><span>Imprimir garantía N° ' + E(g.numero) +
        (lista.length > 1 ? " · " + E(g.producto) + (g.numero_serie ? " · " + E(g.numero_serie) : "") : "") +
        "</span>";
      imprimir.parentNode.insertBefore(a, imprimir);
    });
  }

  setInterval(function () {
    if (!/^#\/sales\/new/.test(location.hash)) return;
    engancharCobro();
    armar();
    pintar();
  }, 500);

  /* -------------------------------------------------- #/para_facturar */
  var estado = "pendiente";
  var ventas = [];

  function plata(n) {
    var v = Number(n) || 0;
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function dato(nombre, valor, copiar) {
    if (!valor) return "";
    return (
      '<button type="button" class="dv-dato" data-dv-copiar="' + E(copiar == null ? valor : copiar) + '"><small>' +
      E(nombre) + "</small>" + E(valor) + "</button>"
    );
  }
  function tarjeta(v) {
    var f = v.factura;
    var hecha = f.estado === "facturada";
    var arts = v.articulos.map(function (a) {
      return (a.cantidad !== 1 ? a.cantidad + "× " : "") + E(a.nombre) + " · " + plata(a.total);
    });
    return (
      '<div class="dv-venta' + (hecha ? " dv-hecha" : "") + '" data-dv-venta="' + E(v.id) + '">' +
      '<div class="cv-venta-cab"><span class="dv-letra">' + E(f.tipo) + "</span>" +
      '<span class="cv-hora">' + E(v.fecha) + '</span><span class="cv-num">' + E(v.numero) + "</span>" +
      '<span class="cv-cliente">' + E(f.quien) + '</span><span class="cv-total">' + plata(v.total) + "</span></div>" +
      '<div class="dv-datos">' +
      dato(f.documento_tipo, f.documento) +
      dato(f.tipo === "A" ? "Razón social" : "Nombre y apellido", f.quien) +
      dato("Condición frente al IVA", f.condicion_iva) +
      dato("Domicilio", f.domicilio) +
      dato("Mail", f.email) +
      dato("Celular", f.celular) +
      dato("Importe total", plata(v.total), String(v.total).replace(".", ",")) +
      "</div>" +
      '<div class="dv-arts">' + arts.join("<br>") + "</div>" +
      v.garantias
        .map(function (g) {
          return (
            '<div class="dv-arts"><a target="_blank" rel="noopener" href="/slatt/modulos/garantias/certificado.html?id=' +
            E(g.id) + '">Garantía N° ' + E(g.numero) + "</a> · " + E(g.producto) +
            (g.serie ? " · Serie " + E(g.serie) : ' · <a class="dv-alerta" href="#/garantias/' + E(g.id) + '/edit">falta el N° de serie</a>') +
            "</div>"
          );
        })
        .join("") +
      (v.debe > 0 ? '<div class="dv-alerta">Todavía debe ' + plata(v.debe) + "</div>" : "") +
      (v.devuelto > 0 ? '<div class="dv-alerta">Tiene una devolución de ' + plata(v.devuelto) + "</div>" : "") +
      '<div class="dv-acciones">' +
      (hecha
        ? '<span class="cv-gris">Facturada' + (f.numero ? " · N° " + E(f.numero) : "") +
          (f.facturada_por ? " · " + E(f.facturada_por) : "") + "</span>" +
          '<button type="button" class="btn btn-sm btn-link" data-dv-deshacer>Volver a "Sin facturar"</button>'
        : '<input class="form-control" maxlength="30" placeholder="N° de factura (opcional)" aria-label="N° de factura" />' +
          '<button type="button" class="btn btn-primary" data-dv-facturar>Ya la facturé</button>') +
      "</div></div>"
    );
  }
  function pintarLista() {
    var q = parejo($id("dv_buscar").value);
    var filas = ventas.filter(function (v) {
      var f = v.factura;
      return (
        !q ||
        parejo(
          [f.quien, f.documento, f.numero, v.numero]
            .concat(
              v.articulos.map(function (a) {
                return a.nombre;
              }),
            )
            .join(" "),
        ).indexOf(q) >= 0
      );
    });
    var aviso = $id("dv_aviso");
    aviso.hidden = filas.length > 0;
    aviso.textContent = q
      ? "No encontré ventas con eso."
      : estado === "pendiente"
        ? "No hay ventas sin facturar."
        : "Todavía no marcaste ninguna como facturada.";
    $id("dv_lista").innerHTML = filas.map(tarjeta).join("");
  }
  function cargar() {
    var pedido = estado;
    Slatt.api("GET", API + "/lista", { estado: estado })
      .then(function (l) {
        if (pedido !== estado) return;
        ventas = l || [];
        pintarLista();
      })
      .catch(function (e) {
        ventas = [];
        $id("dv_lista").innerHTML = "";
        $id("dv_aviso").hidden = false;
        $id("dv_aviso").textContent = e.message;
      });
  }
  function copiar(texto) {
    var listo = function () {
      Slatt.aviso("success", "Copiado: " + texto);
    };
    var aMano = function () {
      // Sin https (la PC del local) el navegador no deja usar navigator.clipboard.
      var t = document.createElement("textarea");
      t.value = texto;
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.appendChild(t);
      t.select();
      var ok = document.execCommand("copy");
      t.remove();
      if (ok) listo();
      else Slatt.aviso("error", "No pude copiarlo.");
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texto).then(listo, aMano);
    else aMano();
  }
  function marcar(caja, facturada) {
    var numero = caja.querySelector("input");
    Slatt.api("POST", API + "/facturada", {
      venta_id: caja.getAttribute("data-dv-venta"),
      facturada: facturada,
      numero: numero ? numero.value : "",
    })
      .then(function () {
        Slatt.aviso("success", facturada ? 'Pasó a "Facturadas".' : 'Volvió a "Sin facturar".');
        cargar();
      })
      .catch(function (e) {
        Slatt.aviso("error", e.message);
      });
  }
  $id("para_facturar").addEventListener("click", function (e) {
    var filtro = e.target.closest("[data-dv-estado]");
    var c = e.target.closest("[data-dv-copiar]");
    var caja = e.target.closest("[data-dv-venta]");
    if (filtro) {
      estado = filtro.getAttribute("data-dv-estado");
      document.querySelectorAll("#para_facturar [data-dv-estado]").forEach(function (b) {
        b.classList.toggle("activo", b === filtro);
      });
      cargar();
    } else if (c) copiar(c.getAttribute("data-dv-copiar"));
    else if (e.target.closest("[data-dv-facturar]")) marcar(caja, true);
    else if (e.target.closest("[data-dv-deshacer]")) marcar(caja, false);
  });
  $id("dv_buscar").addEventListener("input", pintarLista);

  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.para_facturar = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("para_facturar", "view_para_facturar_page");
      document.title = "Para facturar - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      cargar();
    },
  };
})();
