/*
 * Módulo GARANTÍAS (pantalla).
 *
 * Rutas:
 *   #/garantias              listado
 *   #/garantias/new          completar garantía nueva
 *   #/garantias/<id>/edit    modificar
 *   #/garantias/<id>         ver / imprimir certificado
 *   #/garantias/<venta>/sales   garantía nueva armada desde una venta
 */
(function () {
  "use strict";
  var E = Slatt.escapar;
  var cfg = null;
  var productos = [];
  var buscarTimer = null;

  function $id(id) {
    return document.getElementById(id);
  }

  function cargarConfig() {
    if (cfg) {
      return Promise.resolve(cfg);
    }
    return Slatt.api("GET", "slatt/garantias/config").then(function (c) {
      cfg = c;
      var estados = $id("gar_estado");
      estados.innerHTML = c.estados
        .map(function (e) {
          return "<option>" + E(e) + "</option>";
        })
        .join("");
      $id("gar_leyenda_plazo").textContent =
        "La garantía dura " + c.meses + " meses desde la fecha de entrega.";
      return c;
    });
  }

  function cargarProductos(seleccionado) {
    return Slatt.api("GET", "slatt/garantias/productos").then(function (lista) {
      productos = lista || [];
      var grupos = {};
      productos.forEach(function (p) {
        (grupos[p.categoria] = grupos[p.categoria] || []).push(p);
      });
      var html = '<option value="">— Elegir —</option>';
      Object.keys(grupos)
        .sort()
        .forEach(function (cat) {
          html +=
            '<optgroup label="' +
            E(cat) +
            '">' +
            grupos[cat]
              .map(function (p) {
                return (
                  '<option value="' +
                  p.id +
                  '"' +
                  (p.id === seleccionado ? " selected" : "") +
                  ">" +
                  E(p.nombre) +
                  "</option>"
                );
              })
              .join("") +
            "</optgroup>";
        });
      $id("gar_producto").innerHTML = html;
    });
  }

  function cargarVendedores() {
    Slatt.api("GET", "slatt/garantias/vendedores")
      .then(function (v) {
        $id("gar_vendedores").innerHTML = (v || [])
          .map(function (x) {
            return '<option value="' + E(x) + '">';
          })
          .join("");
      })
      .catch(function () {
        /* opcional */
      });
  }

  function vista(modo) {
    Slatt.mostrarPagina("garantias", "view_garantias_page");
    $("#garantias .gar-solo-lista").toggle(modo === "lista");
    $("#garantias .gar-solo-form").toggle(modo === "form");
  }

  /* ------------------------------------------------------------ listado */
  function listar() {
    vista("lista");
    $id("gar_titulo").textContent = "Garantías hechas";
    var q = $id("gar_buscar").value.trim();
    $id("gar_lista").innerHTML = '<div class="text-muted p-3">Cargando…</div>';
    Slatt.api("GET", "slatt/garantias", q ? { q: q } : {})
      .then(function (filas) {
        if (!filas || !filas.length) {
          $id("gar_lista").innerHTML =
            '<div class="gar-vacio">' +
            (q
              ? "No encontré garantías con eso."
              : "Todavía no hay garantías.") +
            "</div>";
          return;
        }
        $id("gar_lista").innerHTML = filas
          .map(function (g) {
            var c = g.cliente || {};
            var quien = c.nombre
              ? E(c.nombre + " " + c.apellido)
              : "Sin cliente";
            var prod =
              g.producto && g.producto.nombre
                ? E(g.producto.nombre)
                : "Sin producto";
            var det =
              prod +
              " · Venta " +
              (Slatt.fecha(g.fecha_venta) || "—") +
              (g.fecha_entrega
                ? " · Entrega " + Slatt.fecha(g.fecha_entrega)
                : "") +
              (g.vence ? " · Vence " + Slatt.fecha(g.vence) : "") +
              (g.numero_serie ? " · Serie " + E(g.numero_serie) : "");
            return (
              '<div class="gar-fila">' +
              '<div class="gar-info"><b>N° ' +
              g.numero +
              " · " +
              quien +
              "</b><span>" +
              det +
              "</span></div>" +
              '<span class="gar-badge gar-' +
              E(g.estado_mostrar).replace(/\s/g, "-") +
              '">' +
              E(g.estado_mostrar) +
              "</span>" +
              '<div class="gar-btns">' +
              '<a class="btn btn-light btn-sm" target="_blank" rel="noopener" href="/slatt/modulos/garantias/certificado.html?id=' +
              g.id +
              '"><i class="feather icon-printer"></i> Ver</a>' +
              '<a class="btn btn-light btn-sm" href="#/garantias/' +
              g.id +
              '/edit"><i class="feather icon-edit-2"></i> Modificar</a>' +
              '<button type="button" class="btn btn-outline-danger btn-sm" data-borrar="' +
              g.id +
              '" data-numero="' +
              g.numero +
              '"><i class="feather icon-trash-2"></i></button>' +
              "</div></div>"
            );
          })
          .join("");
      })
      .catch(function (e) {
        $id("gar_lista").innerHTML =
          '<div class="gar-vacio">No pude cargar las garantías: ' +
          E(e.message) +
          "</div>";
      });
  }

  function borrar(id, numero) {
    confirmar(
      "Borrar garantía",
      "¿Seguro que querés borrar la garantía N° " + numero + "?",
      "Sí, borrar",
      "Cancelar",
    ).then(function (si) {
      if (!si) {
        return;
      }
      Slatt.api("DELETE", "slatt/garantias/" + id)
        .then(function () {
          Slatt.aviso("success", "Garantía borrada.");
          listar();
        })
        .catch(function (e) {
          Slatt.aviso("error", e.message);
        });
    });
  }

  /* --------------------------------------------------------- formulario */
  function limpiarForm() {
    [
      "gar_id",
      "gar_cliente_id",
      "gar_venta_id",
      "gar_venta_numero",
      "gar_cli_nombre",
      "gar_cli_apellido",
      "gar_cli_dni",
      "gar_cli_celular",
      "gar_cli_email",
      "gar_serie",
      "gar_vendedor",
      "gar_notas",
      "gar_cliente_q",
    ].forEach(function (i) {
      $id(i).value = "";
    });
    $id("gar_fecha_venta").value = cfg.hoy;
    $id("gar_fecha_entrega").value = cfg.hoy;
    $id("gar_estado").value = "Activa";
    $id("gar_error").style.display = "none";
    $id("gar_desde_venta").style.display = "none";
    $id("gar_cliente_sug").innerHTML = "";
    asociarCliente(null);
    esEmpresa(false);
    $("#garantias .gar-solo-editar").hide();
  }

  function asociarCliente(c) {
    var box = $id("gar_cliente_asociado");
    if (!c) {
      $id("gar_cliente_id").value = "";
      box.style.display = "none";
      return;
    }
    $id("gar_cliente_id").value = c.id;
    box.innerHTML =
      '<i class="feather icon-user"></i> Asociada a <b>' +
      E(c.nombre_completo || c.nombre + " " + c.apellido) +
      '</b> <a href="javascript:void(0)" id="gar_desasociar">quitar</a>';
    box.style.display = "";
    $id("gar_desasociar").onclick = function () {
      asociarCliente(null);
    };
  }

  function esEmpresa(si) {
    var a = $id("gar_cli_apellido");
    a.required = !si;
    a.closest(".form-group").style.display = si ? "none" : "";
    $id("gar_form").setAttribute("data-empresa", si ? "1" : "");
  }

  function llenarCliente(c) {
    esEmpresa(c.empresa === true);
    $id("gar_cli_nombre").value = c.nombre || "";
    $id("gar_cli_apellido").value = c.apellido || "";
    $id("gar_cli_dni").value = c.dni || "";
    $id("gar_cli_celular").value = c.celular || "";
    $id("gar_cli_email").value = c.email || "";
  }

  function abrirForm(titulo, despues) {
    vista("form");
    $id("gar_titulo").textContent = titulo;
    cargarVendedores();
    return cargarConfig()
      .then(function () {
        limpiarForm();
        return cargarProductos();
      })
      .then(function () {
        if (despues) {
          return despues();
        }
      })
      .then(function () {
        setTimeout(function () {
          $id("gar_cli_nombre").focus();
        }, 50);
      })
      .catch(function (e) {
        Slatt.aviso("error", e.message);
      });
  }

  function nueva() {
    abrirForm("Completar garantía");
  }

  function editar(id) {
    abrirForm("Modificar garantía", function () {
      return Slatt.api("GET", "slatt/garantias/" + id).then(function (g) {
        $id("gar_titulo").textContent = "Garantía N° " + g.numero;
        $id("gar_id").value = g.id;
        llenarCliente(g.cliente || {});
        if (g.cliente_id) {
          asociarCliente({
            id: String(g.cliente_id),
            nombre: g.cliente.nombre,
            apellido: g.cliente.apellido,
          });
        }
        $id("gar_venta_id").value = g.venta_id || "";
        $id("gar_venta_numero").value = g.venta_numero || "";
        if (g.producto_id) {
          $id("gar_producto").value = String(g.producto_id);
        }
        if (
          g.producto_id &&
          $id("gar_producto").value !== String(g.producto_id) &&
          g.producto &&
          g.producto.nombre
        ) {
          $id("gar_producto").insertAdjacentHTML(
            "beforeend",
            '<option value="" selected>' +
              E(g.producto.nombre) +
              " (ya no está en la lista)</option>",
          );
        }
        $id("gar_serie").value = g.numero_serie || "";
        $id("gar_fecha_venta").value = g.fecha_venta || "";
        $id("gar_fecha_entrega").value = g.fecha_entrega || "";
        $id("gar_vendedor").value = g.vendedor || "";
        $id("gar_estado").value = g.estado || "Activa";
        $id("gar_notas").value = g.notas || "";
        $("#garantias .gar-solo-editar").show();
      });
    });
  }

  function desdeVenta(ventaId) {
    abrirForm("Garantía desde una venta", function () {
      return Slatt.api("GET", "slatt/garantias/desde-venta/" + ventaId).then(
        function (v) {
          $id("gar_venta_id").value = v.venta_id;
          $id("gar_venta_numero").value = v.venta_numero || "";
          $id("gar_fecha_venta").value = v.fecha_venta || cfg.hoy;
          $id("gar_vendedor").value = v.vendedor || "";
          if (v.cliente) {
            llenarCliente(v.cliente);
            asociarCliente({
              id: v.cliente_id,
              nombre: v.cliente.nombre,
              apellido: v.cliente.apellido,
            });
          }
          var conocidos = (v.productos || []).filter(function (p) {
            return productos.some(function (x) {
              return x.id === p.producto_id;
            });
          });
          if (conocidos.length) {
            $id("gar_producto").value = conocidos[0].producto_id;
          }
          var box = $id("gar_desde_venta");
          box.innerHTML =
            '<i class="feather icon-shopping-bag"></i> Armada desde la venta <b>' +
            E(v.venta_numero || "") +
            "</b>" +
            (v.productos && v.productos.length > 1
              ? ". La venta tiene " +
                v.productos.length +
                " productos: elegí cuál lleva garantía (una garantía por producto)."
              : ".");
          box.style.display = "";
        },
      );
    });
  }

  function confirmar(titulo, texto, si, no) {
    if (window.Swal && Swal.fire) {
      return Swal.fire({
        title: titulo,
        text: texto,
        showCancelButton: true,
        confirmButtonText: si,
        cancelButtonText: no,
        reverseButtons: true,
      }).then(function (r) {
        return r.isConfirmed ? true : r.dismiss === "cancel" ? false : null;
      });
    }
    return Promise.resolve(window.confirm(texto));
  }

  function guardar(ev) {
    ev.preventDefault();
    var err = $id("gar_error");
    err.style.display = "none";
    var prodSel = productos.filter(function (p) {
      return p.id === $id("gar_producto").value;
    })[0];
    var datos = {
      cliente_id: $id("gar_cliente_id").value || null,
      cliente: {
        nombre: $id("gar_cli_nombre").value,
        apellido: $id("gar_cli_apellido").value,
        dni: $id("gar_cli_dni").value,
        celular: $id("gar_cli_celular").value,
        email: $id("gar_cli_email").value,
        // Factura A: la razón social va en el nombre y no hay apellido.
        empresa: $id("gar_form").getAttribute("data-empresa") === "1",
      },
      producto_id: prodSel ? prodSel.id : null,
      producto: prodSel
        ? { nombre: prodSel.nombre, categoria: prodSel.categoria }
        : null,
      venta_id: $id("gar_venta_id").value || null,
      venta_numero: $id("gar_venta_numero").value || "",
      numero_serie: $id("gar_serie").value,
      fecha_venta: $id("gar_fecha_venta").value,
      fecha_entrega: $id("gar_fecha_entrega").value,
      vendedor: $id("gar_vendedor").value,
      estado: $id("gar_estado").value,
      notas: $id("gar_notas").value,
    };
    if (
      !datos.cliente.nombre.trim() ||
      (!datos.cliente.apellido.trim() && !datos.cliente.empresa)
    ) {
      err.textContent = "Completá el nombre y el apellido del comprador/a.";
      err.style.display = "";
      return;
    }
    var id = $id("gar_id").value;
    var paso = Promise.resolve(true);
    if (!id && !datos.cliente_id) {
      var nombre = (datos.cliente.nombre + " " + datos.cliente.apellido).trim();
      paso = confirmar(
        "Cliente",
        "¿Querés guardar a " + nombre + " en la lista de clientes?",
        "Sí, guardar cliente",
        "No, solo la garantía",
      ).then(function (r) {
        if (r === null) {
          return null;
        }
        datos.crear_cliente = r;
        return true;
      });
    }
    paso.then(function (seguir) {
      if (!seguir) {
        return;
      }
      $id("gar_guardar").disabled = true;
      return Slatt.api(
        id ? "PUT" : "POST",
        "slatt/garantias" + (id ? "/" + id : ""),
        datos,
      )
        .then(function (g) {
          Slatt.aviso("success", "Garantía N° " + g.numero + " guardada.");
          window.open(
            "/slatt/modulos/garantias/certificado.html?id=" + g.id,
            "_blank",
            "noopener",
          );
          hasher.setHash("garantias");
        })
        .catch(function (e) {
          err.textContent = e.message;
          err.style.display = "";
        })
        .then(function () {
          $id("gar_guardar").disabled = false;
        });
    });
  }

  function buscarCliente() {
    clearTimeout(buscarTimer);
    var q = $id("gar_cliente_q").value.trim();
    var sug = $id("gar_cliente_sug");
    if (q.length < 2) {
      sug.innerHTML = "";
      return;
    }
    buscarTimer = setTimeout(function () {
      Slatt.api("GET", "slatt/garantias/clientes", { q: q }).then(
        function (lista) {
          sug.innerHTML =
            (lista || [])
              .map(function (c, i) {
                return (
                  '<a href="javascript:void(0)" data-i="' +
                  i +
                  '">' +
                  E(c.nombre_completo) +
                  (c.dni ? " · DNI " + E(c.dni) : "") +
                  (c.celular ? " · " + E(c.celular) : "") +
                  "</a>"
                );
              })
              .join("") || '<span class="text-muted">Sin resultados</span>';
          $(sug)
            .find("a")
            .on("click", function () {
              var c = lista[Number(this.getAttribute("data-i"))];
              llenarCliente(c);
              asociarCliente(c);
              sug.innerHTML = "";
              $id("gar_cliente_q").value = "";
            });
        },
      );
    }, 250);
  }

  /* ------------------------------------------------------- engancharse */
  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.garantias = {
    showDataTablePage: listar,
    showAdd: nueva,
    showEdit: editar,
    showDetails: function (id) {
      window.open(
        "/slatt/modulos/garantias/certificado.html?id=" + id,
        "_blank",
        "noopener",
      );
      hasher.replaceHash("garantias");
    },
    showModuleSalesDetails: desdeVenta,
  };

  $id("gar_form").addEventListener("submit", guardar);
  $id("gar_buscar").addEventListener("input", function () {
    clearTimeout(buscarTimer);
    buscarTimer = setTimeout(listar, 300);
  });
  $id("gar_cliente_q").addEventListener("input", buscarCliente);
  $id("gar_lista").addEventListener("click", function (e) {
    var b = e.target.closest("[data-borrar]");
    if (b) {
      borrar(b.getAttribute("data-borrar"), b.getAttribute("data-numero"));
    }
  });

  Slatt.registrarModulo({
    nombre: "garantias",
    menu: { texto: "Garantías", icono: "shield", despuesDe: "view_sales_page" },
  });

  /* Botón "Hacer garantía" en el detalle de una venta de Posnic. */
  /* Posnic dibuja la venta abierta en #sales_doc con una barra .p-doc-toolbar
       (cada vez que se abre otra venta la vuelve a dibujar). */
  function botonEnVenta() {
    var m = (location.hash || "").match(/^#\/sales\/([a-f0-9]{24})$/i);
    if (!m) {
      return;
    }
    var barra = document.querySelector("#sales_doc .p-doc-toolbar");
    if (!barra || barra.querySelector("#slatt_btn_garantia")) {
      return;
    }
    var a = document.createElement("a");
    a.id = "slatt_btn_garantia";
    a.className = "btn btn-sm btn-primary";
    a.href = "#/garantias/" + m[1] + "/sales";
    a.innerHTML = '<i class="feather icon-shield mr-1"></i>Hacer garantía';
    var cerrar = barra.lastElementChild;
    barra.insertBefore(a, cerrar);
    // Si la venta ya tiene garantía (se hace sola al vender), se ve esa.
    Slatt.api("GET", "slatt/garantias", { venta_id: m[1] })
      .then(function (l) {
        if (!l || !l.length || !a.parentNode) return;
        l.reverse().forEach(function (g) {
          var v = document.createElement("a");
          v.className = "btn btn-sm btn-primary";
          v.target = "_blank";
          v.rel = "noopener";
          v.href = "/slatt/modulos/garantias/certificado.html?id=" + g.id;
          v.innerHTML =
            '<i class="feather icon-shield mr-1"></i>Ver garantía N° ' +
            E(g.numero);
          a.parentNode.insertBefore(v, a);
        });
        a.style.display = "none"; // queda para que no se vuelva a agregar
      })
      .catch(function () {
        /* queda "Hacer garantía" */
      });
  }
  function vigilarVentas() {
    var doc = document.getElementById("sales_doc");
    if (!doc) {
      setTimeout(vigilarVentas, 1000);
      return;
    }
    new MutationObserver(botonEnVenta).observe(doc, { childList: true });
    botonEnVenta();
  }
  window.addEventListener("hashchange", botonEnVenta);
  vigilarVentas();

  /* Botón "Hacer garantía" en el cartel de venta terminada: arma la garantía con
     el cliente y el producto de la venta recién guardada. Se escucha la respuesta
     del guardado (POST "sales") sin tocar PosnicPro.post. */
  var ultimaVenta = null;
  $(document).ajaxSuccess(function (ev, xhr, opciones) {
    if (
      !opciones ||
      !/^POST$/i.test(opciones.type || opciones.method || "") ||
      !/(^|\/)sales(\?|$)/.test(opciones.url || "")
    )
      return;
    var r = xhr && xhr.responseJSON;
    var id = r && r.type === "success" && r.data && r.data.sales_id;
    if (!id) return;
    ultimaVenta = String(id);
    botonEnVentaTerminada();
  });
  function botonEnVentaTerminada() {
    var acciones = document.querySelector("#newsalespage .sale-done-actions");
    if (!acciones || !ultimaVenta) return;
    var a = acciones.querySelector("#slatt_btn_garantia_fin");
    if (!a) {
      a = document.createElement("a");
      a.id = "slatt_btn_garantia_fin";
      a.className = "btn btn-outline-success btn-block";
      a.innerHTML =
        '<i class="feather icon-shield mr-2"></i><span>Hacer garantía de esta venta</span>';
      var imprimir = acciones.querySelector(".sale-done-print");
      acciones.insertBefore(a, imprimir ? imprimir.nextSibling : null);
    }
    a.href = "#/garantias/" + ultimaVenta + "/sales";
  }
})();
