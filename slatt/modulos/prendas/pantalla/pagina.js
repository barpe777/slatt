/*
 * Módulo PRENDAS (pantalla).
 *
 * 1. #/prendas: artículos por talle y color.
 *    - Buscar: lista con el stock total; al tocar uno, su grilla talle x color.
 *      En la grilla se toca un número para cambiar el stock (queda en Movimientos de stock).
 *    - Artículo nuevo / editar: código, descripción, tipo, marca, precio, conjunto,
 *      talles (grupos: corpiño contorno y copa, letras, números, único), colores y
 *      el stock de cada combinación.
 *    - Cargar la lista (Excel/CSV) y Marcas y precio en efectivo (solo la dueña).
 *
 * 2. En "Nueva venta" pone arriba la caja "Artículo": se escribe el código que se
 *    saben de memoria (o parte de la descripción), aparece la grilla del artículo y
 *    se toca el talle y color para sumarlo a la venta. Si el artículo forma conjunto,
 *    aparece también la grilla de la otra prenda (se vende junto o por separado).
 *    El botón "Precio en efectivo" aplica el descuento de cada marca a los renglones.
 *
 * Los talles/colores se crean con el importador de Posnic (items/itemsImport), igual
 * que el resto de Slatt, y después se unen a su artículo (POST slatt/prendas/vincular).
 */
(function () {
  "use strict";

  var API = "slatt/prendas";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var E = function (s) {
    return Slatt.escapar(s);
  };
  var cfg = { marcas: [], tipos: [], talles: {}, colores: [], puede_editar: false, admin: false };

  function plata(n) {
    return (
      "$ " +
      Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    );
  }
  function numero(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/[$\s]/g, "");
    if (!s) return null;
    if (s.indexOf(",") !== -1 && s.indexOf(".") !== -1) {
      s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
    } else if (s.indexOf(",") !== -1) s = s.replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function esUnico(s) {
    var n = String(s || "").trim().toLowerCase();
    return !n || n === "único" || n === "unico";
  }
  function estado(id, tipo, texto) {
    var e = $id(id);
    if (!e) return;
    e.className = "pr-estado" + (tipo ? " pr-" + tipo : "");
    e.textContent = texto || "";
  }

  /* ================================================================ página */
  function vista(nombre) {
    ["lista", "detalle", "form", "importar", "marcas"].forEach(function (v) {
      var s = $id("pr_v_" + v);
      if (s) s.hidden = v !== nombre;
    });
    Array.prototype.forEach.call(document.querySelectorAll(".pr-pestana"), function (b) {
      b.classList.toggle("activa", b.getAttribute("data-vista") === (nombre === "detalle" ? "lista" : nombre));
    });
    if (nombre === "lista") buscar();
    if (nombre === "marcas") pintarMarcas();
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#prendas [data-vista]");
    if (!b) return;
    e.preventDefault();
    var v = b.getAttribute("data-vista");
    if (v === "form" && b.hasAttribute("data-nuevo")) abrirForm(null);
    else vista(v);
  });

  /* ---------- lista ---------- */
  var tBuscar = null;
  function buscar() {
    var q = $id("pr_q").value.trim();
    var tipo = $id("pr_tipo").value;
    $id("pr_lista").innerHTML = '<div class="pr-vacio">Buscando…</div>';
    Slatt.api("GET", API + "/articulos", { q: q, tipo: tipo, limite: 300 })
      .then(function (lista) {
        if (!lista.length) {
          $id("pr_lista").innerHTML =
            '<div class="pr-vacio">' +
            (q || tipo ? "No hay artículos con eso." : "Todavía no hay artículos. Cargalos con “Artículo nuevo” o “Cargar la lista”.") +
            "</div>";
          return;
        }
        $id("pr_lista").innerHTML = lista
          .map(function (a) {
            return (
              '<button type="button" class="pr-item" data-codigo="' + E(a.codigo) + '">' +
              '<span class="pr-item-cod">' + E(a.codigo) + "</span>" +
              '<span class="pr-item-nom">' + E(a.nombre || a.tipo) + (a.marca ? " <small>" + E(a.marca) + "</small>" : "") + "</span>" +
              '<span class="pr-item-tipo">' + E(a.tipo) + "</span>" +
              '<span class="pr-item-precio">' + plata(a.precio) + "</span>" +
              '<span class="pr-item-stock' + (a.stock <= 0 ? " pr-cero" : "") + '">' + E(a.stock) + " en stock</span>" +
              "</button>"
            );
          })
          .join("");
      })
      .catch(function (err) {
        $id("pr_lista").innerHTML = '<div class="pr-vacio">' + E(err.message) + "</div>";
      });
  }
  $id("pr_q").addEventListener("input", function () {
    clearTimeout(tBuscar);
    tBuscar = setTimeout(buscar, 250);
  });
  $id("pr_tipo").addEventListener("change", buscar);
  $id("pr_lista").addEventListener("click", function (e) {
    var b = e.target.closest(".pr-item");
    if (b) abrirDetalle(b.getAttribute("data-codigo"));
  });

  /* ---------- grilla talle x color ---------- */
  function grilla(a, opciones) {
    opciones = opciones || {};
    var talles = a.talles.length ? a.talles : ["Único"];
    var colores = a.colores.length ? a.colores : ["Único"];
    var porClave = {};
    a.variantes.forEach(function (v) {
      porClave[v.talle + "|" + v.color] = v;
    });
    // Columnas y filas que de verdad tienen algo.
    colores = colores.filter(function (c) {
      return talles.some(function (t) {
        return porClave[t + "|" + c];
      });
    });
    talles = talles.filter(function (t) {
      return colores.some(function (c) {
        return porClave[t + "|" + c];
      });
    });
    if (!talles.length) return '<div class="pr-vacio">Este artículo no tiene talles ni colores cargados.</div>';
    var html = '<div class="pr-scroll"><table class="pr-grilla"><thead><tr><th>Talle</th>';
    colores.forEach(function (c) {
      html += "<th>" + E(esUnico(c) ? "Stock" : c) + "</th>";
    });
    html += "</tr></thead><tbody>";
    talles.forEach(function (t) {
      html += "<tr><th>" + E(t) + "</th>";
      colores.forEach(function (c) {
        var v = porClave[t + "|" + c];
        if (!v) {
          html += '<td class="pr-no">—</td>';
          return;
        }
        html +=
          '<td><button type="button" class="pr-celda' +
          (v.stock <= 0 ? " pr-cero" : v.stock <= 1 ? " pr-poco" : "") +
          '" data-id="' + E(v.id) + '" data-itemid="' + E(v.itemid) + '" title="' + E(v.nombre) + '">' +
          E(v.stock) +
          "</button></td>";
      });
      html += "</tr>";
    });
    html += "</tbody></table></div>";
    if (opciones.ayuda) html = '<div class="pr-ayuda">' + opciones.ayuda + "</div>" + html;
    return html;
  }

  function cabecera(a) {
    return (
      '<div class="pr-cab"><div><span class="pr-cab-cod">' + E(a.codigo) + "</span> " +
      E(a.nombre || a.tipo) +
      (a.marca ? ' <span class="pr-cab-marca">' + E(a.marca) + "</span>" : "") +
      '</div><div class="pr-cab-precio">' + plata(a.precio) +
      (a.precio_efectivo !== null && a.precio_efectivo !== undefined
        ? ' <span class="pr-efectivo">Efectivo ' + plata(a.precio_efectivo) + " (−" + E(a.desc_efectivo) + "%)</span>"
        : "") +
      "</div></div>"
    );
  }

  var actual = null;
  function abrirDetalle(codigo) {
    vista("detalle");
    $id("pr_detalle").innerHTML = '<div class="pr-vacio">Cargando…</div>';
    Slatt.api("GET", API + "/articulo", { codigo: codigo })
      .then(function (a) {
        actual = a;
        var html =
          cabecera(a) +
          '<div class="pr-datos">' + E(a.tipo) + " · " + E(a.stock_total) + " prendas en stock" +
          (a.conjunto_con ? " · forma conjunto con <a href=\"#\" class=\"pr-ir\" data-codigo=\"" + E(a.conjunto_con) + '">' + E(a.conjunto_con) + "</a>" : "") +
          "</div>" +
          grilla(a, {
            ayuda: cfg.puede_editar ? "Tocá un número para cambiar el stock de ese talle y color." : "",
          });
        if (cfg.puede_editar)
          html +=
            '<div class="pr-acciones"><button type="button" class="btn btn-primary" id="pr_editar">Editar, sumar talles o colores</button>' +
            (cfg.admin ? '<button type="button" class="btn btn-outline-danger" id="pr_borrar">Borrar artículo</button>' : "") +
            "</div>";
        html += '<div class="pr-estado" id="pr_det_estado" role="status"></div>';
        $id("pr_detalle").innerHTML = html;
      })
      .catch(function (err) {
        $id("pr_detalle").innerHTML = '<div class="pr-vacio">' + E(err.message) + "</div>";
      });
  }

  $id("pr_detalle").addEventListener("click", function (e) {
    var ir = e.target.closest(".pr-ir");
    if (ir) {
      e.preventDefault();
      abrirDetalle(ir.getAttribute("data-codigo"));
      return;
    }
    if (e.target.id === "pr_editar") {
      abrirForm(actual);
      return;
    }
    if (e.target.id === "pr_borrar") {
      if (!window.confirm("¿Borrar el artículo " + actual.codigo + " con todos sus talles y colores? Las ventas hechas no se tocan.")) return;
      Slatt.api("POST", API + "/borrar", { codigo: actual.codigo })
        .then(function () {
          Slatt.aviso("success", "Artículo " + actual.codigo + " borrado.");
          vista("lista");
        })
        .catch(function (err) {
          estado("pr_det_estado", "error", err.message);
        });
      return;
    }
    var celda = e.target.closest(".pr-celda");
    if (!celda || !cfg.puede_editar) return;
    var v = actual.variantes.find(function (x) {
      return x.id === celda.getAttribute("data-id");
    });
    var nuevo = window.prompt("Stock de " + v.nombre + " (hoy: " + v.stock + ")", String(v.stock));
    if (nuevo === null) return;
    var n = numero(nuevo);
    if (n === null || isNaN(n)) {
      estado("pr_det_estado", "error", "El stock tiene que ser un número.");
      return;
    }
    Slatt.api("POST", API + "/stock", { id: v.id, stock: n })
      .then(function (r) {
        v.stock = r.stock;
        celda.textContent = r.stock;
        celda.classList.toggle("pr-cero", r.stock <= 0);
        celda.classList.toggle("pr-poco", r.stock === 1);
        estado("pr_det_estado", "ok", "Listo: " + v.nombre + " ahora tiene " + r.stock + ".");
      })
      .catch(function (err) {
        estado("pr_det_estado", "error", err.message);
      });
  });

  /* ---------- alta / edición ---------- */
  var form = { talles: [], colores: [], stock: {}, existentes: {}, editando: null };

  function abrirForm(a) {
    form = { talles: [], colores: [], stock: {}, existentes: {}, editando: a ? a.codigo : null };
    $id("pr_f_codigo").value = a ? a.codigo : "";
    $id("pr_f_codigo").readOnly = !!a;
    $id("pr_f_nombre").value = a ? a.nombre : "";
    $id("pr_f_tipo").value = a ? a.tipo : cfg.tipos[0] || "";
    $id("pr_f_marca").value = a ? a.marca : "";
    $id("pr_f_precio").value = a ? a.precio : "";
    $id("pr_f_costo").value = a && a.costo ? a.costo : "";
    $id("pr_f_conjunto").value = a ? a.conjunto_con : "";
    if (a) {
      form.talles = a.talles.slice();
      form.colores = a.colores.slice();
      a.variantes.forEach(function (v) {
        form.stock[v.talle + "|" + v.color] = v.stock;
        form.existentes[v.talle + "|" + v.color] = true;
      });
    }
    $id("pr_copas").hidden = true;
    estado("pr_form_estado", "", "");
    pintarForm();
    vista("form");
    if (!a) $id("pr_f_codigo").focus();
  }

  function talleLindo(t) {
    t = String(t || "").trim();
    return esUnico(t) ? "Único" : t.toUpperCase().replace(/\s+/g, "");
  }
  function colorLindo(c) {
    c = String(c || "").trim();
    return esUnico(c) ? "Único" : c.toLowerCase().replace(/(^|\s)\S/g, function (x) {
      return x.toUpperCase();
    });
  }
  function sumarTalle(t) {
    t = talleLindo(t);
    if (t && form.talles.indexOf(t) === -1) form.talles.push(t);
  }
  function sumarColor(c) {
    c = colorLindo(c);
    if (c && form.colores.indexOf(c) === -1) form.colores.push(c);
  }

  function chips(lista, tipo) {
    return lista
      .map(function (x) {
        var fijo = form.existentes && Object.keys(form.existentes).some(function (k) {
          var p = k.split("|");
          return tipo === "talle" ? p[0] === x : p[1] === x;
        });
        return (
          '<span class="pr-chip">' + E(x) +
          (fijo ? "" : ' <button type="button" data-quitar-' + tipo + '="' + E(x) + '" aria-label="Quitar">×</button>') +
          "</span>"
        );
      })
      .join("");
  }

  function pintarForm() {
    var presets = cfg.talles || {};
    $id("pr_presets").innerHTML = Object.keys(presets)
      .map(function (k) {
        return '<button type="button" class="btn btn-sm btn-outline-secondary" data-preset="' + E(k) + '">' + E(k) + "</button>";
      })
      .join("");
    $id("pr_talles").innerHTML = chips(form.talles, "talle") || '<span class="pr-ayuda">Sin talles: queda “Único”.</span>';
    $id("pr_colores").innerHTML = chips(form.colores, "color") || '<span class="pr-ayuda">Sin colores: queda “Único”.</span>';
    $id("pr_colores_sug").innerHTML = (cfg.colores || [])
      .filter(function (c) {
        return form.colores.indexOf(c) === -1;
      })
      .map(function (c) {
        return '<button type="button" class="pr-chip pr-chip-sug" data-color="' + E(c) + '">+ ' + E(c) + "</button>";
      })
      .join("");
    pintarGrillaForm();
  }

  function pintarGrillaForm() {
    var talles = form.talles.length ? form.talles : ["Único"];
    var colores = form.colores.length ? form.colores : ["Único"];
    var html = '<table class="pr-grilla pr-grilla-form"><thead><tr><th>Talle</th>';
    colores.forEach(function (c) {
      html += "<th>" + E(esUnico(c) ? "Stock" : c) + "</th>";
    });
    html += "</tr></thead><tbody>";
    talles.forEach(function (t) {
      html += "<tr><th>" + E(t) + "</th>";
      colores.forEach(function (c) {
        var k = t + "|" + c;
        var v = form.stock[k];
        html +=
          '<td><input type="text" inputmode="numeric" class="form-control pr-stock" data-clave="' + E(k) + '" value="' +
          (v === undefined || v === null ? "" : E(v)) + '" placeholder="0" aria-label="Stock ' + E(t) + " " + E(c) + '"></td>';
      });
      html += "</tr>";
    });
    html += "</tbody></table>";
    $id("pr_grilla_form").innerHTML = html;
  }

  $id("pr_grilla_form").addEventListener("input", function (e) {
    if (e.target.classList.contains("pr-stock")) form.stock[e.target.getAttribute("data-clave")] = e.target.value;
  });

  $id("pr_v_form").addEventListener("click", function (e) {
    var p = e.target.getAttribute && e.target.getAttribute("data-preset");
    if (p) {
      var val = cfg.talles[p];
      if (Array.isArray(val)) {
        val.forEach(sumarTalle);
        if (val.length === 1 && esUnico(val[0])) form.talles = ["Único"];
        pintarForm();
      } else if (val && val.contornos) {
        pintarCopas(val);
      }
      return;
    }
    var qt = e.target.getAttribute && e.target.getAttribute("data-quitar-talle");
    if (qt) {
      form.talles = form.talles.filter(function (x) {
        return x !== qt;
      });
      pintarForm();
      return;
    }
    var qc = e.target.getAttribute && e.target.getAttribute("data-quitar-color");
    if (qc) {
      form.colores = form.colores.filter(function (x) {
        return x !== qc;
      });
      pintarForm();
      return;
    }
    var col = e.target.getAttribute && e.target.getAttribute("data-color");
    if (col) {
      sumarColor(col);
      pintarForm();
      return;
    }
    if (e.target.id === "pr_copas_sumar") {
      var marcados = Array.prototype.map.call(document.querySelectorAll("#pr_copas input:checked"), function (i) {
        return i.value;
      });
      var contornos = marcados.filter(function (x) {
        return /^c:/.test(x);
      });
      var copas = marcados.filter(function (x) {
        return /^k:/.test(x);
      });
      contornos.forEach(function (c) {
        if (!copas.length) sumarTalle(c.slice(2));
        copas.forEach(function (k) {
          sumarTalle(c.slice(2) + k.slice(2));
        });
      });
      $id("pr_copas").hidden = true;
      pintarForm();
    }
  });

  function pintarCopas(val) {
    var c = $id("pr_copas");
    c.hidden = false;
    c.innerHTML =
      '<div class="pr-ayuda">Marcá los contornos y las copas que tiene este modelo (90B = contorno 90, copa B).</div>' +
      '<div class="pr-copas-fila"><b>Contorno</b>' +
      val.contornos
        .map(function (x) {
          return '<label><input type="checkbox" value="c:' + E(x) + '"> ' + E(x) + "</label>";
        })
        .join("") +
      '</div><div class="pr-copas-fila"><b>Copa</b>' +
      (val.copas || [])
        .map(function (x) {
          return '<label><input type="checkbox" value="k:' + E(x) + '"> ' + E(x) + "</label>";
        })
        .join("") +
      '</div><button type="button" class="btn btn-sm btn-primary" id="pr_copas_sumar">Sumar estos talles</button>';
  }

  function alEnter(input, fn) {
    input.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      e.preventDefault();
      String(input.value)
        .split(/[,;]+/)
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean)
        .forEach(fn);
      input.value = "";
      pintarForm();
    });
  }
  alEnter($id("pr_talle_nuevo"), sumarTalle);
  alEnter($id("pr_color_nuevo"), sumarColor);

  /* Guarda artículos: preparar -> importador de Posnic -> vincular. */
  function guardarArticulos(articulos, avance) {
    var resumen = { nuevas: 0, actualizados: 0, errores: [] };
    var tandas = [];
    for (var i = 0; i < articulos.length; i += 100) tandas.push(articulos.slice(i, i + 100));
    var hechas = 0;
    return tandas
      .reduce(function (p, tanda) {
        return p.then(function () {
          return Slatt.api("POST", API + "/preparar", { articulos: tanda })
            .then(function (r) {
              resumen.actualizados += r.actualizados || 0;
              resumen.errores = resumen.errores.concat(r.errores || []);
              var filas = r.nuevas || [];
              resumen.nuevas += filas.length;
              var sub = [];
              for (var j = 0; j < filas.length; j += 400) sub.push(filas.slice(j, j + 400));
              return sub.reduce(function (q, f) {
                return q.then(function () {
                  return Slatt.api("POST", "items/itemsImport", { result: f }).catch(function (err) {
                    throw new Error("Posnic no pudo crear los talles y colores: " + err.message);
                  });
                });
              }, Promise.resolve());
            })
            .then(function () {
              return Slatt.api("POST", API + "/vincular", {
                codigos: tanda.map(function (a) {
                  return a.codigo;
                }),
              });
            })
            .then(function () {
              hechas += tanda.length;
              if (avance) avance(hechas, articulos.length);
            });
        });
      }, Promise.resolve())
      .then(function () {
        return resumen;
      });
  }

  $id("pr_form").addEventListener("submit", function (e) {
    e.preventDefault();
    var codigo = $id("pr_f_codigo").value.trim();
    if (!codigo) return estado("pr_form_estado", "error", "Poné el código del artículo.");
    var precio = numero($id("pr_f_precio").value);
    if (precio === null || isNaN(precio)) return estado("pr_form_estado", "error", "Poné el precio (solo números).");
    var talles = form.talles.length ? form.talles : ["Único"];
    var colores = form.colores.length ? form.colores : ["Único"];
    var celdas = [];
    for (var i = 0; i < talles.length; i++)
      for (var j = 0; j < colores.length; j++) {
        var k = talles[i] + "|" + colores[j];
        var s = numero(form.stock[k]);
        if (s !== null && isNaN(s)) return estado("pr_form_estado", "error", "El stock de " + talles[i] + " " + colores[j] + " no es un número.");
        celdas.push({ talle: talles[i], color: colores[j], stock: s === null ? (form.existentes[k] ? null : 0) : s });
      }
    if (celdas.length > 300) return estado("pr_form_estado", "error", "Son " + celdas.length + " combinaciones: como máximo 300 por artículo.");
    var art = {
      codigo: codigo,
      nombre: $id("pr_f_nombre").value,
      tipo: $id("pr_f_tipo").value,
      marca: $id("pr_f_marca").value,
      precio: precio,
      conjunto_con: $id("pr_f_conjunto").value,
      celdas: celdas,
    };
    if (cfg.admin) art.costo = $id("pr_f_costo").value;
    var boton = $id("pr_guardar");
    boton.disabled = true;
    estado("pr_form_estado", "", "Guardando…");
    guardarArticulos([art])
      .then(function (r) {
        boton.disabled = false;
        if (r.errores.length) return estado("pr_form_estado", "error", r.errores.join(" "));
        Slatt.aviso("success", "Artículo " + codigo.toUpperCase() + " guardado.");
        abrirDetalle(codigo);
      })
      .catch(function (err) {
        boton.disabled = false;
        estado("pr_form_estado", "error", err.message);
      });
  });

  /* ---------- importar ---------- */
  var previa = null;
  $id("pr_archivo").addEventListener("change", function () {
    var f = this.files && this.files[0];
    if (!f) return;
    $id("pr_importar_vista").innerHTML = '<div class="pr-vacio">Leyendo ' + E(f.name) + "…</div>";
    var lector = new FileReader();
    lector.onload = function () {
      var base64 = String(lector.result).split(",")[1] || "";
      Slatt.api("POST", API + "/importar/vista-previa", { archivo: base64, nombre: f.name })
        .then(mostrarPrevia)
        .catch(function (err) {
          $id("pr_importar_vista").innerHTML = '<div class="pr-estado pr-error">' + E(err.message) + "</div>";
        });
    };
    lector.readAsDataURL(f);
  });

  function mostrarPrevia(r) {
    previa = r;
    var html =
      '<div class="pr-resumen">' + r.resumen.articulos + " artículos (" + r.resumen.nuevos + " nuevos), " +
      r.resumen.variantes + " talles/colores.</div>";
    if (r.errores.length)
      html += '<div class="pr-estado pr-error">' + r.errores.slice(0, 30).map(E).join("<br>") + (r.errores.length > 30 ? "<br>…" : "") + "</div>";
    html +=
      '<div class="pr-scroll"><table class="pr-tabla"><thead><tr><th>Artículo</th><th>Descripción</th><th>Marca</th><th>Tipo</th><th>Precio</th><th>Talles</th><th>Colores</th><th>Stock</th><th></th></tr></thead><tbody>' +
      r.articulos
        .slice(0, 500)
        .map(function (a) {
          var talles = {};
          var colores = {};
          var stock = 0;
          a.celdas.forEach(function (c) {
            talles[c.talle] = 1;
            colores[c.color] = 1;
            stock += Number(c.stock) || 0;
          });
          return (
            "<tr><td><b>" + E(a.codigo) + "</b></td><td>" + E(a.nombre) + "</td><td>" + E(a.marca) + "</td><td>" + E(a.tipo) +
            "</td><td>" + (a.precio === null ? "—" : plata(a.precio)) + "</td><td>" + E(Object.keys(talles).join(", ")) +
            "</td><td>" + E(Object.keys(colores).join(", ")) + "</td><td>" + stock + "</td><td>" + (a.existe ? "ya existe" : "nuevo") + "</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>" +
      (r.articulos.length > 500 ? '<div class="pr-ayuda">Se muestran los primeros 500.</div>' : "") +
      '<div class="pr-acciones"><button type="button" class="btn btn-primary" id="pr_importar_ok"' + (r.articulos.length ? "" : " disabled") +
      ">Cargar " + r.articulos.length + " artículos</button></div>" +
      '<div class="pr-estado" id="pr_importar_estado" role="status"></div>';
    $id("pr_importar_vista").innerHTML = html;
  }

  $id("pr_importar_vista").addEventListener("click", function (e) {
    if (e.target.id !== "pr_importar_ok" || !previa) return;
    e.target.disabled = true;
    var arts = previa.articulos.map(function (a) {
      var x = { codigo: a.codigo, celdas: a.celdas };
      if (a.nombre) x.nombre = a.nombre;
      if (a.marca) x.marca = a.marca;
      if (a.tipo) x.tipo = a.tipo;
      if (a.precio !== null) x.precio = a.precio;
      if (a.costo !== null) x.costo = a.costo;
      return x;
    });
    guardarArticulos(arts, function (hechos, total) {
      estado("pr_importar_estado", "", "Cargando… " + hechos + " de " + total);
    })
      .then(function (r) {
        estado(
          "pr_importar_estado",
          r.errores.length ? "error" : "ok",
          "Listo: " + r.nuevas + " talles/colores nuevos, " + r.actualizados + " actualizados." +
            (r.errores.length ? " Con problemas: " + r.errores.join(" ") : ""),
        );
      })
      .catch(function (err) {
        e.target.disabled = false;
        estado("pr_importar_estado", "error", err.message);
      });
  });

  /* ---------- marcas ---------- */
  function pintarMarcas() {
    var filas = cfg.marcas.length ? cfg.marcas : [{ nombre: "", desc_efectivo: "" }];
    $id("pr_marcas_tabla").innerHTML =
      "<thead><tr><th>Marca</th><th>Descuento en efectivo (%)</th><th></th></tr></thead><tbody>" +
      filas
        .map(function (m) {
          return (
            '<tr><td><input type="text" class="form-control pr-m-nombre" maxlength="40" value="' + E(m.nombre) + '"></td>' +
            '<td><input type="text" inputmode="decimal" class="form-control pr-m-desc" value="' + E(m.desc_efectivo) + '" placeholder="0"></td>' +
            '<td><button type="button" class="btn btn-sm btn-outline-secondary pr-m-quitar" aria-label="Quitar">×</button></td></tr>'
          );
        })
        .join("") +
      "</tbody>";
  }
  $id("pr_marca_mas").addEventListener("click", function () {
    var tb = $id("pr_marcas_tabla").querySelector("tbody");
    var tr = document.createElement("tr");
    tr.innerHTML =
      '<td><input type="text" class="form-control pr-m-nombre" maxlength="40"></td><td><input type="text" inputmode="decimal" class="form-control pr-m-desc" placeholder="0"></td><td><button type="button" class="btn btn-sm btn-outline-secondary pr-m-quitar" aria-label="Quitar">×</button></td>';
    tb.appendChild(tr);
    tr.querySelector("input").focus();
  });
  $id("pr_marcas_tabla").addEventListener("click", function (e) {
    if (e.target.classList.contains("pr-m-quitar")) e.target.closest("tr").remove();
  });
  $id("pr_marcas_guardar").addEventListener("click", function () {
    var marcas = Array.prototype.map.call($id("pr_marcas_tabla").querySelectorAll("tbody tr"), function (tr) {
      return { nombre: tr.querySelector(".pr-m-nombre").value, desc_efectivo: tr.querySelector(".pr-m-desc").value };
    });
    Slatt.api("POST", API + "/marcas", { marcas: marcas })
      .then(function (lista) {
        cfg.marcas = lista;
        llenarMarcas();
        estado("pr_marcas_estado", "ok", "Marcas guardadas.");
      })
      .catch(function (err) {
        estado("pr_marcas_estado", "error", err.message);
      });
  });

  function llenarMarcas() {
    $id("pr_marcas_lista").innerHTML = cfg.marcas
      .map(function (m) {
        return '<option value="' + E(m.nombre) + '">';
      })
      .join("");
  }

  /* ================================================================ venta */
  function ponerCajaVenta() {
    var venta = $id("sales_new");
    var columna = $id("items_view_hide");
    if (!venta || !columna) return;
    if (columna.querySelector(".pv-caja")) return;
    var caja = document.createElement("div");
    caja.className = "pv-caja";
    caja.innerHTML =
      '<div class="pv-fila">' +
      '<input type="text" id="pv_codigo" class="form-control" autocomplete="off" spellcheck="false" placeholder="Artículo: código o descripción + Enter" aria-label="Artículo">' +
      '<button type="button" class="btn pv-efectivo" id="pv_efectivo" title="Aplica el descuento en efectivo de cada marca">Precio en efectivo</button>' +
      "</div>" +
      '<div id="pv_resultado"></div>';
    caja.querySelector(".pv-fila").appendChild(Slatt.botonVentaRapida());
    columna.insertBefore(caja, columna.firstChild);
  }

  function mostrarEnVenta(a) {
    var html = '<div class="pv-art">' + cabecera(a) + grilla(a, { ayuda: "Tocá el talle y color para sumarlo a la venta." }) + "</div>";
    if (a.conjunto) {
      html +=
        '<div class="pv-art pv-conjunto"><div class="pv-conj-tit">Conjunto: también se vende esta prenda</div>' +
        cabecera(a.conjunto) + grilla(a.conjunto) + "</div>";
    }
    html += '<div class="pr-estado" id="pv_estado" role="status"></div>';
    $id("pv_resultado").innerHTML = html;
  }

  function buscarEnVenta(q) {
    if (!q) {
      $id("pv_resultado").innerHTML = "";
      return;
    }
    $id("pv_resultado").innerHTML = '<div class="pr-vacio">Buscando…</div>';
    Slatt.api("GET", API + "/articulo", { codigo: q })
      .then(mostrarEnVenta)
      .catch(function (err) {
        if (err.status !== 404) throw err;
        return Slatt.api("GET", API + "/articulos", { q: q, limite: 30 }).then(function (lista) {
          if (lista.length === 1) return Slatt.api("GET", API + "/articulo", { codigo: lista[0].codigo }).then(mostrarEnVenta);
          $id("pv_resultado").innerHTML = lista.length
            ? '<div class="pv-lista">' +
              lista
                .map(function (a) {
                  return (
                    '<button type="button" class="pr-item" data-pv-codigo="' + E(a.codigo) + '"><span class="pr-item-cod">' + E(a.codigo) +
                    '</span><span class="pr-item-nom">' + E(a.nombre || a.tipo) + (a.marca ? " <small>" + E(a.marca) + "</small>" : "") +
                    '</span><span class="pr-item-precio">' + plata(a.precio) + '</span><span class="pr-item-stock' + (a.stock <= 0 ? " pr-cero" : "") + '">' +
                    E(a.stock) + "</span></button>"
                  );
                })
                .join("") +
              "</div>"
            : '<div class="pr-vacio">No hay ningún artículo con “' + E(q) + "”.</div>";
        });
      })
      .catch(function (err) {
        $id("pv_resultado").innerHTML = '<div class="pr-estado pr-error">' + E(err.message) + "</div>";
      });
  }

  function itemDePosnic(itemid) {
    return new Promise(function (resolve, reject) {
      PosnicPro.get(
        { url: "items/getOnlineItemsAjaxList", data: "query=" + encodeURIComponent(itemid) + "&limit=20" },
        function (r) {
          var lista = (r && r.suggestions) || [];
          var it = lista.find(function (x) {
            return String(x.itemid || "").toUpperCase() === String(itemid).toUpperCase();
          });
          if (it) resolve(it);
          else reject(new Error("No encontré " + itemid + " para la venta."));
        },
        function () {
          reject(new Error("No pude traer el artículo. Probá de nuevo."));
        },
      );
    });
  }

  document.addEventListener("keydown", function (e) {
    if (e.target && e.target.id === "pv_codigo" && e.key === "Enter") {
      e.preventDefault();
      buscarEnVenta(e.target.value.trim());
    }
  });

  document.addEventListener("click", function (e) {
    var cod = e.target.closest && e.target.closest("[data-pv-codigo]");
    if (cod) {
      Slatt.api("GET", API + "/articulo", { codigo: cod.getAttribute("data-pv-codigo") }).then(mostrarEnVenta);
      return;
    }
    var celda = e.target.closest && e.target.closest("#pv_resultado .pr-celda");
    if (celda) {
      var itemid = celda.getAttribute("data-itemid");
      celda.disabled = true;
      itemDePosnic(itemid)
        .then(function (it) {
          PosnicPro.sales.addScannedItem(it);
          estado("pv_estado", "ok", "✓ " + it.item_name);
          celda.disabled = false;
        })
        .catch(function (err) {
          celda.disabled = false;
          estado("pv_estado", "error", err.message);
        });
      return;
    }
    if (e.target.id === "pv_efectivo") aplicarEfectivo();
  });

  /* Descuento en efectivo por marca, en cada renglón de la venta. */
  function aplicarEfectivo() {
    var filas = Array.prototype.map.call(document.querySelectorAll("#sales_new [id^='addSalesLineItemName_']"), function (c) {
      return c.id.slice("addSalesLineItemName_".length);
    });
    if (!filas.length) {
      Slatt.aviso("warning", "Primero sumá prendas a la venta.");
      return;
    }
    var ids = filas.map(function (id) {
      var el = $id("addSalesLineItemId_" + id);
      return (el && (el.getAttribute("data-product-id") || el.textContent.trim())) || id;
    });
    Slatt.api("POST", API + "/lineas", { ids: ids })
      .then(function (info) {
        var aplicadas = 0;
        var sin = [];
        filas.forEach(function (id, i) {
          var d = info[ids[i]];
          var pct = d ? Number(d.desc_efectivo) || 0 : 0;
          if (!pct) {
            sin.push($id("addSalesLineItemName_" + id).textContent.trim());
            return;
          }
          ponerDescuento(id, pct);
          aplicadas++;
        });
        if (aplicadas)
          Slatt.aviso("success", "Precio en efectivo aplicado a " + aplicadas + (aplicadas === 1 ? " prenda." : " prendas."));
        if (sin.length) Slatt.aviso("warning", "Sin descuento en efectivo (la marca no tiene): " + sin.join(", "));
      })
      .catch(function (err) {
        Slatt.aviso("error", err.message);
      });
  }

  function ponerDescuento(id, pct) {
    var signo = "%";
    var td = $id("addSalesLineItemDiscount_" + id);
    if (td) td.innerHTML = pct + '<span id="discountSign' + id + '">' + signo + "</span>";
    var t;
    if ((t = $id("addSalesLinediscountval_" + id))) t.textContent = pct;
    if ((t = $id("addSalesLineDiscountPercentage_" + id))) t.textContent = pct;
    if ((t = $id("saleInlineDiscountPer_" + id))) t.textContent = Number(pct).toFixed(2);
    if ((t = $id("saleInlineDiscount_" + id))) t.textContent = "0";
    if ((t = $id("addSalesLineDiscountAmount_" + id))) t.textContent = "0";
    if ((t = $id("addSalesLineItemDiscountprint_" + id))) t.textContent = pct + "%";
    var taxType = ($id("addSalesLineItemTaxType_" + id) || {}).textContent || "";
    var tax = parseFloat(($id("addSalesLineItemTax_" + id) || {}).textContent) || 0;
    PosnicPro.sales.commonInlineCalculation(id, taxType, tax);
  }

  setInterval(function () {
    if (/^#\/sales\/new/.test(location.hash)) ponerCajaVenta();
  }, 500);

  /* ================================================================ arranque */
  function cargarConfig() {
    return Slatt.api("GET", API + "/config").then(function (c) {
      cfg = c;
      document.body.classList.toggle("pr-admin", !!c.admin);
      document.body.classList.toggle("pr-edita", !!c.puede_editar);
      $id("pr_tipo").innerHTML =
        '<option value="">Todos los tipos</option>' +
        c.tipos
          .map(function (t) {
            return '<option value="' + E(t) + '">' + E(t) + "</option>";
          })
          .join("");
      $id("pr_f_tipo").innerHTML = c.tipos
        .map(function (t) {
          return '<option value="' + E(t) + '">' + E(t) + "</option>";
        })
        .join("");
      llenarMarcas();
    });
  }
  var listo = cargarConfig().catch(function (e) {
    console.error("[slatt] prendas: config", e);
  });

  window.PosnicPro = window.PosnicPro || {};
  PosnicPro.prendas = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("prendas", "view_prendas_page");
      document.title = "Artículos - " + (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
      listo.then(function () {
        vista("lista");
        $id("pr_q").focus();
      });
    },
  };
})();
