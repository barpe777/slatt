/*
 * SLATT - textos de Posnic que quedan en inglés.
 *
 * Posnic ya viene traducido casi todo al español; lo que falta son textos escritos
 * directo en el código. Acá se cambian en pantalla, sin tocar Posnic:
 *   - TEXTOS: texto exacto -> texto en español ("" = sacarlo de la pantalla)
 *   - PATRONES: textos con números o fechas adentro
 * Un local puede sumar los suyos en local.json -> "traducciones": { "Texto": "Texto" }.
 */
(function () {
  "use strict";

  var TEXTOS = {
    // Venta
    Action: "Acción",
    Qty: "Cant.",
    "Payment note": "Nota de pago",
    "Sale note": "Nota de venta",
    "Walk-in Customer": "Consumidor final",
    "Walk-in customer": "Consumidor final",
    "Nothing parked - press Hold on a sale and it waits here.": "",
    "New customer will be saved with the sale.":
      "El cliente nuevo se guarda con la venta.",
    "Customer details": "Datos del cliente",
    "Add customer details": "Agregar datos del cliente",
    "Sale date": "Fecha de venta",
    // Listados y buscadores
    Save: "Guardar",
    Today: "Hoy",
    today: "hoy",
    Items: "Artículos",
    Inactive: "Inactivos",
    "No stock": "Sin stock",
    "Low stock": "Stock bajo",
    "Search sales": "Buscar ventas",
    "Search sales by bill number, customer or phone":
      "Buscar ventas por número, cliente o teléfono",
    "Export filtered sales to CSV": "Exportar las ventas filtradas a CSV",
    "Search items": "Buscar artículos",
    "Search items by name, SKU or barcode":
      "Buscar artículos por nombre, SKU o código de barras",
    "Search categories": "Buscar categorías",
    "Search stock logs": "Buscar movimientos de stock",
    "Search employees": "Buscar empleados",
    "Search employees by name or email": "Buscar empleados por nombre o mail",
    "Search customers": "Buscar clientes",
    "Choose a customer category": "Elegí una categoría de cliente",
    Refresh: "Actualizar",
    Search: "Buscar",
    Rows: "Filas",
    Empty: "Vacío",
    Email: "Mail",
    Paid: "Pagada",
    Unpaid: "Impaga",
    Partial: "Parcial",
    // Ticket
    "Leave blank to print nothing. Applies to all paper sizes.":
      "Dejalo vacío para no imprimir nada. Vale para todos los tamaños de papel.",
    // Caja
    Resume: "Retomar",
    "Enter Cash Amount": "¿Cuánto efectivo hay?",
    "Cash(Net Cash Payment)": "Efectivo",
    "Cash(net cash payment)": "Efectivo",
    IN: "ENTRADA",
    Open: "Abrir",
    Closed: "Cerrada",
  };

  var PATRONES = [
    [/^(\d+) items?$/, "$1 artículos"],
    [/^(\d+) qty$/, "$1 u."],
    [/^(\d+) in stock$/i, "$1 en stock"],
    [/^No Records on (.+) - (.+)$/, "No hay registros entre $1 y $2"],
    [/^No Records$/, "No hay registros"],
    [/^Create (.+) · add details$/, "Crear $1 · agregar datos"],
  ];

  // Meses sueltos que quedan en inglés en algunos calendarios ("December, 2026").
  var MESES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  var MESES_ES = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
  ];
  PATRONES.push([
    new RegExp("^(" + MESES.join("|") + ")(,?\\s*\\d{0,4})$"),
    function (_, mes, resto) {
      return MESES_ES[MESES.indexOf(mes)] + resto;
    },
  ]);

  var MARCA = /\b(Posnic|POSNIC)\b(?! POS| Innovations)/;
  var MARCA_TODAS = /\b(Posnic|POSNIC)\b(?! POS| Innovations)/g;

  function traducir(t) {
    var limpio = t.trim();
    if (!limpio) return null;
    if (Object.prototype.hasOwnProperty.call(TEXTOS, limpio)) {
      return t.replace(limpio, TEXTOS[limpio]);
    }
    for (var i = 0; i < PATRONES.length; i++) {
      if (PATRONES[i][0].test(limpio)) {
        return t.replace(
          limpio,
          limpio.replace(PATRONES[i][0], PATRONES[i][1]),
        );
      }
    }
    // La marca: cualquier "Posnic" que quede en pantalla dice "Slatt", menos el aviso
    // de licencia ("Posnic POS", "Posnic Innovations"), que tiene que quedar.
    if (MARCA.test(t)) {
      return t.replace(MARCA_TODAS, function (m) {
        return m === "POSNIC" ? "SLATT" : "Slatt";
      });
    }
    return null;
  }

  function textoNodo(n) {
    // Posnic a veces deja el título dos veces (<lang>texto<span>texto</span></lang>,
    // ej. "AcciónAcción" en la venta): queda solo el del span, que es el que actualiza.
    var p = n.parentElement;
    if (
      p &&
      p.tagName === "LANG" &&
      n.nodeValue.trim() &&
      p.querySelector("span[class$='_head_text']")
    ) {
      n.nodeValue = "";
      return;
    }
    // Las líneas de la venta guardan datos en el texto (Posnic lee de ahí la
    // unidad, el código...): no se tocan.
    if (p && p.closest("[id^='addSalesLine']")) return;
    var nuevo = traducir(n.nodeValue);
    if (nuevo === null || nuevo === n.nodeValue) return;
    n.nodeValue = nuevo;
    // Un aviso que se saca: si queda una fila vacía de una tabla, se oculta.
    if (!nuevo.trim()) {
      var fila = n.parentElement && n.parentElement.closest("tr");
      if (fila && !fila.textContent.trim()) fila.style.display = "none";
    }
  }

  var ATRIBUTOS = ["placeholder", "title", "data-original-title"];
  function elemento(el) {
    for (var i = 0; i < ATRIBUTOS.length; i++) {
      var v = el.getAttribute(ATRIBUTOS[i]);
      if (v) {
        var nuevo = traducir(v);
        if (nuevo !== null && nuevo !== v) el.setAttribute(ATRIBUTOS[i], nuevo);
      }
    }
    // El valor de un campo (ej. el cliente "Walk-in Customer" en la venta) no se toca:
    // Posnic lo usa para guardar. Solo se cambia lo que se lee.
  }

  function recorrer(raiz) {
    if (raiz.nodeType === 3) {
      textoNodo(raiz);
      return;
    }
    if (
      raiz.nodeType !== 1 ||
      raiz.tagName === "SCRIPT" ||
      raiz.tagName === "STYLE"
    )
      return;
    elemento(raiz);
    var w = document.createTreeWalker(
      raiz,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    );
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) textoNodo(n);
      else if (n.tagName !== "SCRIPT" && n.tagName !== "STYLE") elemento(n);
    }
  }

  var pendientes = [];
  var agendado = false;
  function procesar() {
    agendado = false;
    var lista = pendientes;
    pendientes = [];
    for (var i = 0; i < lista.length; i++) {
      if (lista[i].isConnected) recorrer(lista[i]);
    }
  }

  Slatt.traducir = {
    iniciar: function (local) {
      var extra = (local && local.traducciones) || {};
      Object.keys(extra).forEach(function (k) {
        TEXTOS[k] = extra[k];
      });
      recorrer(document.body);
      new MutationObserver(function (cambios) {
        for (var i = 0; i < cambios.length; i++) {
          var c = cambios[i];
          if (c.type === "childList") {
            for (var j = 0; j < c.addedNodes.length; j++)
              pendientes.push(c.addedNodes[j]);
          } else if (c.type === "characterData") {
            pendientes.push(c.target);
          } else if (c.type === "attributes") {
            elemento(c.target);
          }
        }
        if (!agendado && pendientes.length) {
          agendado = true;
          requestAnimationFrame(procesar);
        }
      }).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATRIBUTOS,
      });
    },
    texto: traducir,
  };
})();
