# Propuesta: registro de movimientos (para más adelante)

Pedido: poder controlar después si alguien sacó plata o intentó robar algo, sin que el
sistema se ponga pesado. **Todavía no está hecho**: esto es la idea para cuando se encare.

## Qué anotar (solo lo que mueve plata o mercadería)

| Movimiento                                        | Por qué importa                                  |
| ------------------------------------------------- | ------------------------------------------------ |
| Venta anulada, devuelta o editada después de cobrar | es la forma típica de "hacer desaparecer" una venta |
| Descuento manual o cambio de precio en la venta   | cobrar menos y quedarse la diferencia            |
| Salida / entrada de efectivo de la caja           | sacar plata del cajón                            |
| Apertura y cierre de caja (esperado, contado, diferencia) | faltantes al cierre                      |
| Ajuste manual de stock (sumar/restar a mano)      | mercadería que "se pierde"                       |
| Borrado de artículos o clientes                   | borrar rastros                                   |
| Cambio de usuarios, roles o permisos              | darse más permisos                               |
| Inicio de sesión fallido repetido                 | alguien probando claves                          |

No se anotan las lecturas (ver listados, buscar, abrir pantallas): son la mayoría de los
pedidos y no dicen nada sobre faltantes.

## Cómo, sin hacerlo pesado

- Una colección `slatt_movimientos` en la base de cada comercio, con un documento chico por
  movimiento: fecha, usuario, qué hizo, sobre qué (venta, caja, artículo), importe o cantidad
  antes/después, y la PC desde la que se hizo.
- Se escribe **después** de responder al usuario (no lo hace esperar) y desde el servidor, no
  desde la pantalla, para que no se pueda saltear.
- Solo se agrega: nadie (ni el admin) puede editar ni borrar entradas desde el sistema.
- Se guardan 12 meses (índice TTL de MongoDB borra solo lo viejo). Con ~10 comercios y unos
  cientos de movimientos por día son pocos MB por año.
- Posnic ya tiene `stocklogs` (movimientos de stock) y un `activity-log` básico: se
  reutilizan donde alcanzan en vez de duplicar.

## Qué vería el dueño

- Una pantalla "Movimientos" solo para admin, con filtros por fecha, empleado y tipo.
- Un resumen diario: anulaciones, descuentos y diferencias de caja por empleado, marcando en
  rojo lo que se sale de lo normal (por ejemplo, más de 3 anulaciones en el día).
