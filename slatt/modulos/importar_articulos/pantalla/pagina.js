/*
 * Módulo ACTUALIZAR ARTÍCULOS DESDE EXCEL (pantalla): #/importar_articulos
 * Subir el archivo -> ver qué cambia -> aplicar.
 */
(function () {
  "use strict";

  var API = "slatt/importar_articulos";
  var $id = function (id) {
    return document.getElementById(id);
  };
  var vista = null; // última vista previa

  function plata(n) {
    return (
      "$ " +
      Number(n || 0).toLocaleString("es-AR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }
  function mostrarError(texto) {
    $id("ia_error").textContent = texto;
    $id("ia_error").hidden = !texto;
  }
  function reiniciar() {
    vista = null;
    $id("ia_archivo").value = "";
    $id("ia_vista").hidden = true;
    mostrarError("");
  }

  /* Pedido con la sesión de Posnic, para lo que no es JSON (la plantilla). */
  function cabeceras() {
    var h = {};
    var t = localStorage.getItem("posnic_jwt_token");
    if (t) h.Authorization = "Bearer " + t;
    return h;
  }

  function descargarPlantilla() {
    fetch("/api/" + API + "/plantilla", {
      credentials: "same-origin",
      headers: cabeceras(),
    })
      .then(function (r) {
        if (!r.ok) throw new Error("No pude armar el Excel.");
        return r.blob();
      })
      .then(function (b) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download =
          "articulos-" + new Date().toISOString().slice(0, 10) + ".xlsx";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
          URL.revokeObjectURL(a.href);
          a.remove();
        }, 1000);
      })
      .catch(function (e) {
        Slatt.aviso("error", e.message);
      });
  }

  function celda(fila, campo, dinero) {
    var nuevo = fila[campo];
    var fmt = function (v) {
      return dinero ? plata(v) : String(v);
    };
    if (nuevo === null || nuevo === undefined) {
      return fila.antes
        ? '<span class="text-muted">' + fmt(fila.antes[campo]) + "</span>"
        : "";
    }
    if (fila.antes && fila.antes[campo] !== nuevo) {
      return (
        '<span class="ia-antes">' +
        fmt(fila.antes[campo]) +
        '</span><span class="ia-nuevo-valor">' +
        fmt(nuevo) +
        "</span>"
      );
    }
    return fmt(nuevo);
  }

  function pintar(datos) {
    vista = datos;
    var r = datos.resumen;
    $id("ia_resumen").innerHTML =
      '<span class="ia-cambia">' +
      r.cambia +
      " cambian</span>" +
      '<span class="ia-igual">' +
      r.igual +
      " sin cambios</span>" +
      '<span class="ia-nuevo">' +
      r.nuevo +
      " no existen</span>" +
      '<span class="ia-error-fila">' +
      r.error +
      " con errores</span>";
    $id("ia_crear_label").hidden = !r.nuevo;
    $id("ia_crear").checked = false;
    var estados = {
      cambia: ["ia-cambia", "Cambia"],
      igual: ["ia-igual", "Sin cambios"],
      nuevo: ["ia-nuevo", "No existe"],
      error: ["ia-error-fila", "Error"],
    };
    // Primero lo que cambia y los errores; lo que queda igual, al final.
    var orden = { error: 0, cambia: 1, nuevo: 2, igual: 3 };
    var filas = datos.filas.slice().sort(function (a, b) {
      return orden[a.estado] - orden[b.estado] || a.fila - b.fila;
    });
    $id("ia_filas").innerHTML = filas
      .map(function (f) {
        var e = estados[f.estado];
        return (
          "<tr><td>" +
          f.fila +
          "</td><td>" +
          Slatt.escapar(f.codigo) +
          "</td><td>" +
          Slatt.escapar(f.nombre) +
          (f.estado === "nuevo" && f.categoria
            ? ' <small class="text-muted">(' +
              Slatt.escapar(f.categoria) +
              ")</small>"
            : "") +
          '</td><td class="text-right">' +
          celda(f, "costo", true) +
          '</td><td class="text-right">' +
          celda(f, "precio", true) +
          '</td><td class="text-right">' +
          celda(f, "stock", false) +
          '</td><td><span class="ia-estado ' +
          e[0] +
          '">' +
          e[1] +
          "</span>" +
          (f.errores.length
            ? '<br><small class="text-danger">' +
              Slatt.escapar(f.errores.join(", ")) +
              "</small>"
            : "") +
          "</td></tr>"
        );
      })
      .join("");
    $id("ia_vista").hidden = false;
    actualizarBoton();
  }

  function actualizarBoton() {
    if (!vista) return;
    var n =
      vista.resumen.cambia +
      ($id("ia_crear").checked ? vista.resumen.nuevo : 0);
    $id("ia_aplicar").disabled = !n;
    $id("ia_aplicar").textContent = n
      ? "Aplicar cambios (" + n + ")"
      : "No hay nada para aplicar";
  }

  function elegirArchivo() {
    var f = $id("ia_archivo").files[0];
    mostrarError("");
    $id("ia_vista").hidden = true;
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) {
      mostrarError("El archivo es muy grande (máximo 10 MB).");
      return;
    }
    var lector = new FileReader();
    lector.onload = function () {
      var base64 = String(lector.result).split(",")[1] || "";
      Slatt.api("POST", API + "/vista-previa", {
        archivo: base64,
        nombre: f.name,
      })
        .then(pintar)
        .catch(function (e) {
          mostrarError(e.message);
        });
    };
    lector.readAsDataURL(f);
  }

  function aplicar() {
    if (!vista) return;
    var cambios = vista.filas
      .filter(function (f) {
        return f.estado === "cambia";
      })
      .map(function (f) {
        return { id: f.id, costo: f.costo, precio: f.precio, stock: f.stock };
      });
    var nuevos = $id("ia_crear").checked
      ? vista.filas.filter(function (f) {
          return f.estado === "nuevo";
        })
      : [];
    var boton = $id("ia_aplicar");
    boton.disabled = true;
    var hecho = [];

    var paso1 = cambios.length
      ? Slatt.api("POST", API + "/aplicar", { cambios: cambios }).then(
          function (r) {
            hecho.push(r.actualizados + " artículos actualizados");
          },
        )
      : Promise.resolve();

    paso1
      .then(function () {
        if (!nuevos.length) return;
        // Los nuevos los crea el importador de Posnic (pide todas sus columnas).
        var filas = nuevos.map(function (f, i) {
          return {
            name: f.nombre,
            itemid: f.codigo || "",
            category_name: f.categoria || "Otro",
            discount_amount: 0,
            discount_percentage: 0,
            tax: 0,
            tax_type: "inclusive",
            mrp_price: f.precio || 0,
            company_price: f.costo || 0,
            selling_price: f.precio || 0,
            available_quantity: f.stock || 0,
            unit: "qty",
            sort_order: i + 1,
          };
        });
        return Slatt.api("POST", "items/itemsImport", { result: filas }).then(
          function () {
            hecho.push(nuevos.length + " artículos nuevos");
          },
        );
      })
      .then(function () {
        Slatt.aviso(
          "success",
          "Listo: " + (hecho.join(" y ") || "sin cambios") + ".",
        );
        reiniciar();
      })
      .catch(function (e) {
        mostrarError(
          (hecho.length ? hecho.join(" y ") + ". Pero después falló: " : "") +
            e.message,
        );
        boton.disabled = false;
      });
  }

  PosnicPro.importar_articulos = {
    showDataTablePage: function () {
      Slatt.mostrarPagina("importar_articulos");
      document.title =
        "Actualizar desde Excel - " +
        (Slatt.local ? Slatt.local.nombre_corto : "Slatt");
    },
  };

  $id("ia_plantilla").addEventListener("click", descargarPlantilla);
  $id("ia_archivo").addEventListener("change", elegirArchivo);
  $id("ia_crear").addEventListener("change", actualizarBoton);
  $id("ia_cancelar").addEventListener("click", reiniciar);
  $id("ia_aplicar").addEventListener("click", aplicar);
})();
