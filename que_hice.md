# Slatt / Honey Whale: qué se hizo

Resumen de todo lo hecho sobre Posnic POS (AGPL-3.0) para el local Honey Whale.
El detalle técnico está en `slatt/que_queda_hacer.md`. Lo pendiente está en `que_hacer.md`.

## Base del sistema

- Slatt se arma como una capa por locales y módulos dentro de `slatt/`, encima de Posnic, sin reescribirlo.
- Un local nuevo es una carpeta en `slatt/locales/<id>/local.json`.
- La marca es Slatt: logo, favicon e íconos. Los avisos de licencia de Posnic se mantienen.
- `iniciar-slatt.bat` levanta el sistema en Windows.

## Honey Whale

- Tiene su logo y el tema "simple".
- La barra de arriba queda fija, con el logo y pestañas: ABM, Ventas, Caja, Garantías, Config. y Salir.
- Los colores son miel, negro y blanco, con rayas de abeja.
- El pie también queda fijo abajo.
- La mayor parte del sistema está traducida al español.
- Hay seis usuarios vendedores con el rol Vendedor. No ven Usuarios, el Excel de precios ni la configuración del local.

## Ventas

- Lo primero de cada venta es el cliente:
  - **Crear cliente:** nombre, apellido, DNI, mail, teléfono y tipo de consumidor (final, responsable inscripto o monotributista, para la factura de ARCA).
  - **Asociar cliente:** se busca uno ya cargado.
- Se sacaron el dibujo de venta vacía, los textos en inglés, el botón de poner en espera y el de limpiar venta.
- El cobro quedó solo con lo necesario:
  - el total
  - "Persona que entrega", que queda guardado en la venta
  - las formas de pago: Efectivo, Crédito, Débito, MercadoPago y Transferencia
- En el cobro ya no aparecen los billetes ni el ticket.

## Artículos y stock

- Precios, costos y stock se actualizan desde un Excel. El sistema muestra qué cambia antes de aplicarlo y cada cambio queda en los movimientos de stock.
- Se cargó el Excel del local: 69 artículos. 61 tienen foto, tomada del modelo que ya estaba cargado.

## Garantías

- Módulo propio: se crean desde una venta, se editan y se imprime el certificado.
- Al borrar una garantía, queda marcada en la base y no se ve más (borrado lógico).

## Personalización

- Todos los usuarios pueden elegir el tamaño de letras: Pequeño, Mediano o Grande.

## Seguridad y estabilidad

- De la carpeta de locales solo se sirven imágenes. Antes se podían abrir la configuración y los datos de la app vieja.
- Las garantías y los clientes piden los permisos correspondientes. Las garantías solo leen ventas del propio local.
- MongoDB ya no se cae por la sincronización de OneDrive.
- Las líneas de la venta no se traducen, porque Posnic lee ese texto al guardar.

## Respaldo y otras PC

- Para hacer una copia de la base y cargarla en otra PC:
  - `node slatt/respaldo.js exportar <carpeta>`
  - `node slatt/respaldo.js importar <carpeta>`
- La guía completa está en `slatt/instalar_en_otra_pc.md`.
- La copia de la base y de las fotos está en OneDrive, en `Desktop\slatt-respaldo`. No se sube al repositorio.
