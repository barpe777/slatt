# Slatt · qué hay y qué queda hacer

Slatt = Posnic POS (base, AGPL-3.0) + la carpeta `slatt/`, donde vive todo lo propio:

```
slatt/
  servidor.js              engancha Slatt en la API de Posnic (api/app.js lo llama)
  aplicar.js               POST /api/slatt/aplicar: pasa local.json a la base (ajustes, formas de pago, categorías, roles)
  front/tema.js, tema.css   tema "simple": barra de arriba con pestañas y menús de botones (local.json -> tema, barra)
  front/slatt.js           corre en el navegador: oculta menú, pone marca del local, carga módulos
  locales/<id>/            un local = una carpeta
    local.json             nombre, logo, datos de la tienda, módulos, menú a ocultar, roles, garantías
    logo.png
    migracion/             scripts para traer datos de la app vieja (los datos_*.json no se suben)
  modulos/<nombre>/        módulos propios
    api.js                 rutas en /api/slatt/<nombre>
    pantalla/              pagina.html, pagina.js, pagina.css (+ otras páginas)
```

## Marca, idioma y lo que Slatt no usa

- **Marca:** en pantalla dice Slatt (títulos, ícono, logo, menú). El pie y "Acerca de" dicen que
  Slatt está basado en Posnic POS (AGPL-3.0) y enlazan el código fuente: es obligatorio, no sacarlo.
  `slatt/front/traducir.js` cambia cualquier "Posnic" que quede suelto en pantalla.
- **Idioma:** arranca en castellano rioplatense (voseo). Solo se ofrecen castellano e inglés
  (`SLATT_TODOS_LOS_IDIOMAS=1` al compilar trae todos). Después de traer cambios de Posnic, correr
  `slatt/herramientas/voseo.py` (ver el encabezado del archivo) y revisar el diff.
- **`slatt/base.json`:** vale para todos los comercios. Apaga y oculta lo de India (GST, reportes GSTR)
  y de restaurante (mesas, comandas, mozos, kiosco, pedidos online, delivery), más los servicios de la
  nube de Posnic. Cada `local.json` suma lo suyo encima. Sin ningún local, Slatt arranca neutro.
- **Comercio nuevo:** moneda peso argentino, hora de Buenos Aires y pie de ticket "¡Gracias por tu compra!".
  El ticket ya no imprime "Made with Posnic".

## Para todos los comercios (slatt/front/slatt.js y base.json)

- **Sin atajos de teclado:** las letras sueltas y Ctrl+número de Posnic (la "w" abría Usuarios)
  están apagados. Las teclas F de la venta (F2, F4, F8, F9) siguen andando.
- **La venta terminada no se cierra sola:** el cartel queda hasta "Nueva venta" o "Cerrar".
- **Ocultos:** "Envíos pendientes", el contador de billetes (denominaciones) de la caja,
  "Cajas que pueden imprimir facturas" (mozos), Configuración → Crédito de clientes y Dispositivos.
- **Módulo `mejoras` (Mejoras y quejas):** va en todos los comercios (`base.json` -> `modulos`).
  Los empleados escriben; el admin ve los mensajes de su comercio y los marca vistos/resueltos.
  Colección `slatt_mejoras` en la base del comercio, con el id del local.
- **Módulo `proveedores` (ABM → Proveedores, solo Honeywhale y solo jefes):** cuenta con cada proveedor
  (Zen viene creado: `local.json` -> `"proveedores"`). Cargar una factura fija la deuda al costo de ese
  día, suma los artículos al stock y actualiza su costo. "Ya vendido" = lo facturado que no está en stock.
- **Cliente en la venta:** recuadro grande "¿Quién compra?" con buscador y "Cliente nuevo". Al
  terminar la venta aparece "Hacer garantía de esta venta" (arma la garantía con cliente y producto).

## Cómo se corre

1. `iniciar-slatt.bat` arranca TODOS los comercios a la vez (`slatt/herramientas/iniciar-locales.js`),
   cada uno en su puerto (`local.json` -> `"puerto"`) y con su propia base, y abre el navegador.
   Se entra por http://honeywhale.localhost:3000 o http://globaltech.localhost:3001: en el login se
   elige el comercio ("¿En qué local entrás?") y adentro hay un selector en la barra para pasar al otro.
   Cada comercio en su propio nombre (`<id>.localhost`) hace que la sesión de cada uno quede aparte.
   `iniciar-slatt.bat <local>` (o `iniciar-globaltech.bat`) arranca uno solo.
   Las direcciones salen de `base.json` -> `"direccion_locales"` (en el servidor: `SLATT_DIRECCION_LOCALES`,
   por ejemplo `https://{id}.slatt.com.ar`).
2. Cada comercio tiene su base (`local.json` -> `"base"`): honeywhale usa `PosnicPro` (la de siempre) y los demás `Slatt_<local>`.
   La primera vez de un comercio nuevo, el .bat pide el usuario y la clave del administrador
   (`slatt/herramientas/crear-comercio.js`) y lo crea vacío, sin datos de muestra.
3. El local activo es `SLATT_LOCAL` (lo pone el .bat; en el servidor, `slatt-alta`: un servicio
   `slatt@<local>` por comercio, no `api/shard.js`, que muestra el mismo local en todos). Sin `SLATT_LOCAL`: el único local que haya o,
   si hay varios, `base.json` -> `local_por_defecto` (honeywhale).
4. La primera vez que entra un administrador (o cuando cambia `local.json`), la pantalla aplica sola
   la configuración del local (`POST /api/slatt/aplicar`; no borra nada). Se puede volver a correr a mano.
5. Cambios en `slatt/front` y `slatt/modulos/*/pantalla` no necesitan compilar; cambios en `frontend/` necesitan `npx gulp build` dentro de `frontend/`.

## Local nuevo

1. Copiar `slatt/locales/honeywhale` a `slatt/locales/<nuevo>` (sin la carpeta `migracion`) y editar `local.json`:
   nombre, `puerto` (uno libre: 3002, 3003...), logo (`logo`, y `logo_barra` si el logo no se ve sobre el color de la barra) y `colores`
   (ver `slatt/front/tema.js`; sin `colores` queda con los de Honey Whale).
2. Si necesita algo que Posnic no tiene, crear `slatt/modulos/<modulo>/` y sumarlo a `"modulos"`.
3. `iniciar-slatt.bat`: la primera vez pide el usuario administrador del comercio nuevo. Aparece solo en el login.

Ejemplo: `slatt/locales/globaltech` (mismas reglas que Honeywhale, vacío, violeta, blanco y azul).

## Esquema (lo pedido → dónde está en Posnic/Slatt)

| Pedido               | Colección MongoDB                   | Notas                                                                                                                                                                     |
| -------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| productos            | `items`                             | SKU = `itemid`, categoría, `company_price` (costo), `selling_price` (venta), `available_quantity` (stock), `reorder_point` (stock mínimo), borrado lógico `del_status: 1` |
| movimientos_stock    | `stocklogs`                         | se ven desde el producto ("historial de stock")                                                                                                                           |
| clientes             | `customers`                         | + `documento` y `observaciones` (agregados en Slatt), `balance` = cuenta corriente                                                                                        |
| usuarios             | `users` + `roles`                   | admin y rol **Vendedor** (definido en local.json). Solo admin ve Usuarios                                                                                                 |
| ventas / venta_items | `sales` (con `items[]`)             | `user_name`, `date`, `customer_id`, `payment_mode`                                                                                                                        |
| pagos_cuenta         | `sales` / transacciones del cliente | "Cobrar" desde la venta impaga o desde el cliente                                                                                                                         |
| cierres_caja         | `cashregister`                      | `closing_expected`, `closing_counted`, `over_short`; queda fijo al cerrar                                                                                                 |
| garantias            | `garantias`                         | **nueva**, módulo `slatt/modulos/garantias`                                                                                                                               |

## Hecho

- Estructura por locales y módulos, local **honeywhale** con logo, nombre y menú reducido.
- Formas de pago: Efectivo, Tarjeta, Transferencia y cuenta corriente (crédito de Posnic).
- Categorías: Monopatín, Bicicleta, Triciclo y Moto eléctrica, Accesorio, Otro.
- Rol Vendedor: vende, ve/crea clientes, ve productos; no toca usuarios, reportes ni ajustes.
- Clientes con DNI/CUIT y observaciones.
- Módulo Garantías: listado con búsqueda, alta (manual o "Hacer garantía" desde una venta), edición, estado (Activa / En reclamo / Anulada), vencimiento, borrado, certificado A4 para imprimir/PDF igual al de la app vieja, certificado en blanco. Ofrece guardar al comprador como cliente.
- Migración de la app vieja: 46 productos (sin precio, stock 0) con fotos, 1 cliente, 2 garantías.
- Ventas, cuenta corriente, listado con filtros (hoy, semana, mes, año, rango) y cierre de caja: los resuelve Posnic tal cual.

## Tema simple (Honeywhale)

`"tema": "simple"` en local.json cambia el marco de Posnic por una barra oscura con el nombre del
local y pestañas. Las pestañas y sus botones salen de `"barra"` (cada botón lleva a una pantalla:
`"ir": "items"` = #/items). `"solo_admin": true` oculta una pestaña o botón para los vendedores.
`"inicio"` es la pantalla al entrar (Honeywhale: la venta).

## Actualizar artículos desde Excel

ABM → "Actualizar precios, costos y stock (Excel)". Columnas: Código, Nombre, Costo, Precio, Stock
(y Categoría para los nuevos). Se busca por código y si no hay, por nombre. Muestra lo que cambia
antes de aplicar; celda vacía = no se toca. El stock que cambia queda en Movimientos de stock.
El botón "Descargar los artículos actuales en Excel" da la plantilla ya cargada.

## Queda hacer

- [ ] Cargar precios y stock reales de los 46 productos.
- [ ] Probar el botón "Hacer garantía" con una venta real (no hice ventas de prueba para no ensuciar el historial).
- [ ] Crear los usuarios vendedores reales con el rol Vendedor.
- [ ] Revisar textos que Posnic deja en inglés en algunas pantallas.
- [ ] App de escritorio (Electron): sumar la carpeta `slatt/` a los archivos que empaqueta.
- [ ] Pantalla de venta más simple (hoy es la de Posnic con fotos de productos).
- [ ] Traducir textos de Posnic que quedan en inglés ("Walk-in Customer" → Consumidor final).
- [ ] Probar las pestañas con un usuario Vendedor.
- [ ] Subir los cambios a GitHub (cuando se decida).

## Tema Honey, vendedores y barra fija (2026-12-02)

- `front/tema.css`: colores del local (miel `#ffd418`, negro, blanco). La barra de arriba es fija (`position: fixed`); `tema.js` mide su alto y lo pone en `--sl-alto-barra` para que la página no quede tapada. El logo del local va en la esquina.
- `front/tema.js`: un usuario que no es admin no puede abrir lo marcado `solo_admin` ni `settings/*`, `users` o `roles`, ni escribiendo la dirección; lo manda a `inicio`. Excepción: `settings/cashregister` (abrir/cerrar caja).
- `front/traducir.js`: saca el título repetido de Posnic (`<lang>Acción<span>Acción</span></lang>`).
- La venta vacía ya no muestra el dibujo (`.sales-cart-image`).
- `servidor.js`: de `/slatt/locales` solo se sirven imágenes; `local.json` y `migracion/` ya no salen por la web.
- Usuarios vendedores de honeywhale creados con el rol Vendedor (las contraseñas no se guardan en el repo).
- Artículos: cargados desde el Excel del local; ver `que_hacer.md`.

## Pendiente: registro de movimientos

Pedido para más adelante (controlar faltantes de plata o mercadería). La propuesta está en
[docs/slatt/registro-movimientos.md](../docs/slatt/registro-movimientos.md).

## Patitas Lencería (2026-12-15)

Tercer local (`slatt/locales/patitas`, puerto 3002, base `Slatt_patitas`). Lencería: cada artículo
(el código que la vendedora sabe de memoria, ej. 320) se vende por talle y color.

- **`modulos/prendas`** (`#/prendas`): un artículo = un código con marca, tipo, precio y una grilla
  talle × color; cada celda es un artículo de Posnic (`320-90B-NEGRO`, con `variant_*`), así la venta,
  el stock y los reportes de Posnic siguen andando. Talles rápidos: corpiño contorno + copa (90B),
  letras, números, único. "Conjunto con" une corpiño y bombacha (se venden juntos o separados).
  Carga desde Excel/CSV (Artículo, Descripción, Marca, Tipo, Talle, Color, Stock, Precio, Costo,
  Código de barras; fila sin artículo sigue el anterior). "Marcas y precio en efectivo" (dueña) guarda
  el % de descuento en efectivo por marca (15 o 20): en la venta, el botón "Precio en efectivo" lo
  pone como descuento de línea. En la venta: caja "Artículo" → código + Enter → grilla → clic suma.
- **`modulos/vales`** (`#/vales`): cambio con vale. Lo devuelto vuelve al stock (con registro de
  stock) y sale un vale numerado e imprimible. Se cobra con la forma de pago "Vale" + el número;
  al guardar la venta se descuenta del saldo.
- **`modulos/hoja_dia`** (`#/hoja_dia`, solo jefes): la hoja amarilla. Día: columnas efectivo /
  tarjeta / transferencia / vale, VTA EFVO… TOTAL VENTAS, EFVO − GTOS = SUBTOTAL − RETIRO = SALDO y
  "¿con qué se vende más?". Mes: totales por día, medios, más vendidos y por tipo.
  `#/hoja_dia_gasto`: la vendedora anota gastos; los retiros solo la dueña (van como salida de
  efectivo de la caja abierta).
- **Vendedora:** rol vendedor; no ve hoja, historial de ventas, reportes ni totales. Cierre de caja
  "a ciegas" (CSS de hoja_dia: cuenta el efectivo sin ver lo esperado ni el total vendido).
- **Señas y apartados:** pago parcial de Posnic (queda en cuenta corriente de la clienta).
- Dos cajas ("Caja 1" y "Caja dueña") porque en Posnic una caja abierta queda a nombre de quien la abrió.
- **Ojo fecha de las ventas:** Posnic guarda `date` de la venta con la hora de la pantalla leída en la
  zona del servidor. hoja_dia agrupa por día con `rangoVentas` (medianoche local del servidor).
  `reporte_dia` todavía usa el rango real: en un servidor en UTC mezcla ventas de la noche. El instalador
  del VPS pone `TZ=America/Argentina/Buenos_Aires`.
- Falta: cargar la lista real (llega en fotos) y los usuarios reales (`crear-usuario.js patitas …`).
  Los módulos de Slatt no se registran en la búsqueda universal (ningún módulo de Slatt lo hace aún).
