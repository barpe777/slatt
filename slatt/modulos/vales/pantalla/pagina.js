/*
 * Módulo VALES (pantalla).
 *
 * #/vales: lista de vales y "Hacer un vale": se elige la prenda que devuelve la
 * clienta (código + talle/color de la grilla de prendas), vuelve al stock y sale el
 * vale numerado para imprimir.
 *
 * En el cobro de la venta agrega "Pagar con vale N°": se busca el vale, se elige la
 * forma de pago Vale y, cuando Posnic guarda la venta, se descuenta del vale lo que
 * se pagó con "Vale".
 */
(function () {
  "use strict";

  var API = "slatt/vales";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  function plata(n) {
    return "$ " + Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function fechaHora(iso) {
    var d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  }
  function estado(id, tipo, texto) {
    var e = $id(id);
    if (!e) return;
    e.className = "va-estado" + (tipo ? " va-" + tipo : "");
    e.textContent = texto || "";
  }

  /* ------------------------------------------------------------- lista */
  var tq = null;
  function cargarLista() {
    Slatt.api("GET", API, { q: $id("va_q").value.trim() })
      .then(function (l) {
        $id("va_lista").innerHTML = l.length
          ? '<table class="va-tabla"><thead><tr><th>N°</th><th>Fecha</th><th>Clienta</th><th>Motivo</th><th>Monto</th><th>Saldo</th><th>Estado</th><th></th></tr></thead><tbody>' +
            l
              .map(function (v) {
                return (
                  "<tr><td><b>" + E(v.numero) + "</b></td><td>" + E(fechaHora(v.fecha)) + "</td><td>" + E(v.clienta) + (v.telefono ? "<br><small>" + E(v.telefono) + "</small>" : "") +
                  "</td><td>" + E(v.motivo) + '</td><td class="va-monto">' + plata(v.monto) + '</td><td class="va-monto"><b>' + plata(v.saldo) + "</b></td><td>" + E(v.estado) +
                  '</td><td><button type="button" class="btn btn-sm btn-outline-secondary" data-va-imprimir="' + E(v.numero) + '">Imprimir</button></td></tr>'
                );
              })
              .join("") +
            "</tbody></table>"
          : '<div class="va-vacio">No hay vales.</div>';
      })
      .catch(function (err) {
        $id("va_lista").innerHTML = '<div class="va-vacio">' + E(err.message) + "</div>";
      });
  }
  $id("va_q").addEventListener("input", function () {
    clearTimeout(tq);
    tq = setTimeout(cargarLista, 250);
  });

  function imprimir(v) {
    var local = Slatt.local || {};
    var t = local.tienda || {};
    var w = window.open("", "_blank", "width=420,height=600");
    if (!w) return Slatt.aviso("warning", "El navegador bloqueó la ventana para imprimir.");
    w.document.write(
      "<!doctype html><html><head><meta charset='utf-8'><title>Vale " + E(v.numero) + "</title><style>" +
        "body{font-family:Georgia,serif;width:300px;margin:10px auto;text-align:center;color:#2f2416}" +
        "h1{font-style:italic;font-weight:400;margin:4px 0}h2{margin:10px 0 2px;font-size:26px}.m{font-size:30px;font-weight:700;margin:6px 0}" +
        "p{margin:3px 0;font-size:13px}hr{border:0;border-top:1px dashed #a8844c;margin:10px 0}ul{text-align:left;font-size:12px;padding-left:18px}" +
        "</style></head><body>" +
        (local.logo ? "<img src='" + E(local.logo) + "' style='width:110px'>" : "<h1>" + E(local.nombre || "") + "</h1>") +
        "<p>" + E(t.direccion || "") + "</p><hr><h2>VALE N° " + E(v.numero) + "</h2>" +
        "<div class='m'>" + plata(v.saldo) + "</div>" +
        (v.saldo !== v.monto ? "<p>(de " + plata(v.monto) + ")</p>" : "") +
        "<p>" + E(fechaHora(v.fecha)) + "</p>" +
        (v.clienta ? "<p>A nombre de: <b>" + E(v.clienta) + "</b></p>" : "") +
        (v.motivo ? "<p>" + E(v.motivo) + "</p>" : "") +
        (v.devueltas.length ? "<ul>" + v.devueltas.map(function (d) { return "<li>" + E(d.cantidad) + "× " + E(d.nombre) + "</li>"; }).join("") + "</ul>" : "") +
        "<hr><p>Para usar en el local. No es válido como factura.</p></body></html>",
    );
    w.document.close();
    setTimeout(function () {
      w.print();
    }, 400);
  }

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest) return;
    var p = t.closest("[data-va-vista]");
    if (p) return vista(p.getAttribute("data-va-vista"));
    var imp = t.closest("[data-va-imprimir]");
    if (imp) {
      Slatt.api("GET", API + "/uno", { numero: imp.getAttribute("data-va-imprimir") }).then(imprimir);
      return;
    }
    var celda = t.closest("#va_grilla .pr-celda");
    if (celda) {
      sumarDevuelta(celda.getAttribute("data-id"), celda.getAttribute("title"));
      return;
    }
    var q = t.closest("[data-va-quitar]");
    if (q) {
      devueltas.splice(Number(q.getAttribute("data-va-quitar")), 1);
      pintarDevueltas();
    }
  });

  function vista(v) {
    $id("va_v_lista").hidden = v !== "lista";
    $id("va_v_nuevo").hidden = v !== "nuevo";
    Array.prototype.forEach.call(document.querySelectorAll(".va-pestana"), function (b) {
      b.classList.toggle("activa", b.getAttribute("data-va-vista") === v);
    });
    if (v === "lista") cargarLista();
    else $id("va_codigo").focus();
  }

  /* ------------------------------------------------------------ vale nuevo */
  var devueltas = [];
  var precios = {};
  function pintarDevueltas() {
    $id("va_devueltas").innerHTML = devueltas.length
      ? devueltas
          .map(function (d, i) {
            return "<tr><td>" + E(d.cantidad) + "×</td><td>" + E(d.nombre) + '</td><td class="va-monto">' + plata(d.precio * d.cantidad) +
              '</td><td><button type="button" class="btn btn-sm btn-outline-secondary" data-va-quitar="' + i + '">×</button></td></tr>';
          })
          .join("")
      : '<tr><td class="va-vacio">Todavía nada.</td></tr>';
    var suma = devueltas.reduce(function (s, d) {
      return s + d.precio * d.cantidad;
    }, 0);
    if (suma) $id("va_monto").value = suma;
  }
  function sumarDevuelta(id, nombre) {
    var ya = devueltas.find(function (d) {
      return d.id === id;
    });
    if (ya) ya.cantidad++;
    else devueltas.push({ id: id, nombre: nombre, cantidad: 1, precio: precios[id] || 0 });
    pintarDevueltas();
  }
  $id("va_codigo").addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    var cod = this.value.trim();
    if (!cod) return;
    Slatt.api("GET", "slatt/prendas/articulo", { codigo: cod })
      .then(function (a) {
        a.variantes.forEach(function (v) {
          precios[v.id] = v.precio;
        });
        // La grilla la arma el módulo prendas (mismo dibujo que en la venta).
        var filas = {};
        a.variantes.forEach(function (v) {
          (filas[v.talle] = filas[v.talle] || {})[v.color] = v;
        });
        var colores = a.colores.filter(function (c) {
          return a.variantes.some(function (v) { return v.color === c; });
        });
        var html =
          '<div class="va-art"><b>' + E(a.codigo) + "</b> " + E(a.nombre || a.tipo) + " · " + plata(a.precio) +
          '</div><div class="va-ayuda-chica">Tocá el talle y color que devuelve.</div><div class="pr-scroll"><table class="pr-grilla"><thead><tr><th>Talle</th>' +
          colores.map(function (c) { return "<th>" + E(c === "Único" ? "Stock" : c) + "</th>"; }).join("") + "</tr></thead><tbody>";
        a.talles.forEach(function (t) {
          if (!filas[t]) return;
          html += "<tr><th>" + E(t) + "</th>";
          colores.forEach(function (c) {
            var v = filas[t][c];
            html += v ? '<td><button type="button" class="pr-celda" data-id="' + E(v.id) + '" title="' + E(v.nombre) + '">' + E(v.stock) + "</button></td>" : '<td class="pr-no">—</td>';
          });
          html += "</tr>";
        });
        $id("va_grilla").innerHTML = html + "</tbody></table></div>";
      })
      .catch(function (err) {
        $id("va_grilla").innerHTML = '<div class="va-estado va-error">' + E(err.message) + "</div>";
      });
  });

  $id("va_hacer").addEventListener("click", function () {
    var b = this;
    b.disabled = true;
    Slatt.api("POST", API, {
      clienta: $id("va_clienta").value,
      telefono: $id("va_telefono").value,
      motivo: $id("va_motivo").value,
      monto: $id("va_monto").value,
      devueltas: devueltas.map(function (d) {
        return { id: d.id, cantidad: d.cantidad };
      }),
    })
      .then(function (v) {
        b.disabled = false;
        estado("va_estado", "ok", "Vale N° " + v.numero + " por " + plata(v.monto) + ". Las prendas volvieron al stock.");
        devueltas = [];
        pintarDevueltas();
        $id("va_grilla").innerHTML = "";
        ["va_codigo", "va_clienta", "va_telefono", "va_monto"].forEach(function (i) {
          $id(i).value = "";
        });
        imprimir(v);
      })
      .catch(function (err) {
        b.disabled = false;
        estado("va_estado", "error", err.message);
      });
  });

  /* ------------------------------------------------- pagar con vale (venta) */
  var valeElegido = null;
  function ponerEnCobro() {
    var tender = $id("tenderpage");
    var formas = $id("payment_id");
    if (!tender || !formas || tender.querySelector(".va-cobro")) return;
    var div = document.createElement("div");
    div.className = "va-cobro";
    div.innerHTML =
      '<label for="va_cobro_n">Pagar con vale N°</label><div class="va-fila"><input type="text" id="va_cobro_n" class="form-control" inputmode="numeric" autocomplete="off">' +
      '<button type="button" class="btn btn-outline-secondary" id="va_cobro_usar">Usar</button></div><div class="va-estado" id="va_cobro_estado"></div>';
    formas.parentNode.insertBefore(div, formas.nextSibling);
  }
  document.addEventListener("click", function (e) {
    if (e.target.id !== "va_cobro_usar") return;
    var n = $id("va_cobro_n").value.trim();
    if (!n) return;
    Slatt.api("GET", API + "/uno", { numero: n })
      .then(function (v) {
        if (v.estado !== "Activo" || !(v.saldo > 0)) {
          valeElegido = null;
          return estado("va_cobro_estado", "error", "El vale " + v.numero + " no tiene saldo (" + v.estado + ").");
        }
        valeElegido = v.numero;
        var radio = document.querySelector('#payment_id input.payment_mode[id="Vale"]');
        if (radio) radio.parentNode.click();
        estado("va_cobro_estado", "ok", "Vale " + v.numero + (v.clienta ? " (" + v.clienta + ")" : "") + ": saldo " + plata(v.saldo) + ". Cobrá hasta ese monto con Vale y el resto con otra forma.");
      })
      .catch(function (err) {
        valeElegido = null;
        estado("va_cobro_estado", "error", err.message);
      });
  });

  // Cuando Posnic guarda la venta nueva (POST "sales"), se descuenta el vale. Se
  // escucha la respuesta del guardado, igual que el módulo garantías.
  $(document).ajaxSuccess(function (ev, xhr, opciones) {
    if (!valeElegido || !opciones || !/^POST$/i.test(opciones.type || opciones.method || "") || !/(^|\/)sales(\?|$)/.test(opciones.url || "")) return;
    var r = xhr && xhr.responseJSON;
    var id = r && r.type === "success" && r.data && r.data.sales_id;
    if (!id) return;
    var numero = valeElegido;
    valeElegido = null;
    var campo = $id("va_cobro_n");
    if (campo) campo.value = "";
    estado("va_cobro_estado", "", "");
    Slatt.api("POST", API + "/usar", { numero: numero, venta: String(id) })
      .then(function (v) {
        Slatt.aviso("success", "Vale " + v.numero + ": queda " + plata(v.saldo) + (v.excedido ? " (se cobró " + plata(v.excedido) + " más que el saldo)" : ""));
      })
      .catch(function (err) {
        Slatt.aviso("error", "La venta se guardó, pero no se descontó el vale " + numero + ": " + err.message);
      });
  });

  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) {
      ponerEnCobro();
    }
  }, 500);

  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.vales = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("vales", "view_vales_page");
      document.title = "Vales - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      pintarDevueltas();
      vista("lista");
    },
  };
})();
