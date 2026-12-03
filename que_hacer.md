# Slatt / Honey Whale: qué hacer ahora

Lista de lo que queda pendiente y de lo que convendría sumar, ordenado por prioridad.
El detalle técnico de lo que ya está hecho está en `slatt/que_queda_hacer.md`.

## Para revisar vos (cosas que dejé hechas y conviene mirar)

- [ ] **Artículos del Excel.** Se cargaron los 69 de `formato joni.xlsx` con su código, costo, precio de venta y stock.
      Cada variante de color quedó como un artículo aparte, como en el Excel. - 61 tomaron la foto y la descripción del modelo que ya estaba cargado (por ejemplo, E2-AZ, E2-NAR y el resto de los E2 usan la foto del E2). - Sin foto quedaron 8: 007D-AAF, 007D-MARIPOSA, casco, casquito, K6E, T2C, T4V y T4V-N. - Los modelos viejos que se reemplazaron (36) están en la Papelera de Posnic, así que se pueden recuperar. - Los 10 modelos que no aparecen en el Excel siguen activos con stock 0: E9T, G4 Max, JL005, M1 Lite, S2, MT4, S6 PRO-S, F6 PRO-S, BW02 y F6.
- [ ] **Nombres con errores de tipeo en el Excel.** Quedaron como venían:
      "TRICICL ROJO", "TRICCLO", "AMRILLO", "NEGRPO", "NEGRP" y "T4N".
      Además, "007C-AZUL" se llama "007C TRICICLO ROJO".
      Corregilos en el Excel y volvé a subirlo, o editalos desde ABM → Artículos.
- [ ] **Artículos de ejemplo de Posnic.** Todavía hay unos 30 artículos de demo (cuadernos, lapiceras, agua, etc.) que aparecen en la venta.
      Hay que pasarlos a la papelera.
- [ ] **Mails de los vendedores.** Posnic pide un mail para cada usuario. Les puse `usuario@honeywhale.local` (ej. `vivi@honeywhale.local`).
      Si cada uno tiene mail real, cambialo en ABM → Usuarios (sirve para recuperar la contraseña).
- [ ] **Probar con un vendedor de verdad.** Entrá con alguno (vivi, yeye, laura, javier, zen o luca) y hacé una venta, abrí y cerrá la caja, cargá un cliente y una garantía.
      Los vendedores no ven Configuración ni Usuarios, y tampoco el Excel de precios.
      Si escriben la dirección a mano, el sistema los manda a Ventas.

## Próximo a hacer (lo más importante)

1. **Factura electrónica ARCA.** El tipo de consumidor del cliente (final / responsable inscripto / monotributista) ya se guarda.
   Falta lo siguiente:
   - elegir la factura A, B o C sola según ese dato
   - pedir el CAE a ARCA (con el certificado y el punto de venta del local)
   - imprimir el comprobante con el QR

   Sin esto, cada venta hay que facturarla aparte.

2. **Precio mayorista y precio con tarjeta.** El Excel trae "Precio Tarjeta", "Precio Cliente" y "Precio Mayorista", que por ahora no se usan.
   Se podría:
   - guardar el mayorista como segundo precio
   - aplicar el recargo de tarjeta al cobrar con tarjeta, en vez de cambiar el precio a mano
3. **Variantes por color.** Hoy cada color es un artículo aparte (E2 azul, E2 naranja...).
   Funciona, pero se podría agrupar por modelo con el color como variante, así la foto y la descripción se cargan una sola vez.
4. **Copia de seguridad automática.** Un respaldo diario de la base, a una carpeta o a la nube, con un botón para restaurar. Hoy no hay ninguno.
5. **Instalar en la PC del local.** Que arranque solo con Windows (o empaquetarlo como programa), con acceso directo y sin pasos técnicos.

## Ideas para después

- **Aviso de stock bajo.** Una pantalla o un aviso con lo que queda por debajo de X unidades, para saber qué pedir.
- **Comprobante de garantía y de venta con el logo de Honey Whale**, listos para mandar por WhatsApp o mail al cliente.
- **Señas y pagos parciales.** La cuenta corriente ya existe, pero se puede armar un flujo simple: "dejó seña de $X, debe $Y".
- **Número de serie / cuadro** de cada bici o monopatín vendido, ligado a la garantía. Sirve para reclamos al proveedor.
- **Reporte del día para el dueño.** Ventas, cobros por medio de pago y diferencia de caja; se puede mandar solo al cerrar la caja.
- **Historial de precios.** Cada vez que se sube el Excel, guardar cuánto valía antes, para ver aumentos.
- **Fotos desde el celular.** Cargar la foto de un artículo sacándola con el teléfono.

## Antes de subir a GitHub

- Revisar que no se suba nada con datos personales. Los datos de la app vieja están en `slatt/locales/honeywhale/migracion/` y no se suben.
- Las contraseñas de los usuarios no están en ningún archivo del repositorio.
