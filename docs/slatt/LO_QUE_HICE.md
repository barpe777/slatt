# Lo que hice: Slatt en internet

Fecha: 4 de diciembre de 2026.

## 1. Propuesta de hosting

- Propuesta completa (costos, dominio, separación por comercio, seguridad,
  licencia AGPL): https://claude.ai/artifact/Dz1qdpnS8irGdAGhvkVtoo
- Elegiste: **VPS de 1 GB en São Paulo** (Vultr, unos USD 5 a 7 por mes).
- **Cambió el 24/12/2026:** cada comercio corre en su propio proceso; ver
  `deploy/servidor/LEEME.md`. Lo que sigue es el diseño anterior.
- Diseño: **un solo proceso de Slatt atiende a todos los comercios**, y cada
  comercio tiene **su propia base de datos, sus propias claves y su propio
  subdominio** (por ejemplo `honeywhale.slatt.com.ar`). Usa `api/shard.js`, que
  ya venía en Posnic, leyendo la lista de comercios de un archivo
  (`/etc/slatt/comercios.json`). Así no hace falta el panel de control de
  Posnic Cloud, que no está en el repo.

## 2. Scripts del servidor (`deploy/servidor/`)

| Archivo | Qué hace |
|---|---|
| `instalar-servidor.sh` | Instala en Ubuntu 24.04: memoria de intercambio de 2 GB, Node 22, MongoDB 8 (solo accesible desde el propio servidor y con poca memoria), compila Slatt, lo deja como servicio `slatt`, nginx, firewall (solo SSH, 80 y 443), fail2ban, SSH solo con llave y actualizaciones de seguridad automáticas. Volver a correrlo actualiza Slatt sin tocar datos ni claves. |
| `alta-comercio.sh` | Queda como `slatt-alta`. Da de alta un comercio (base `slatt_<nombre>`, claves nuevas, configuración de nginx y certificado HTTPS), y también lista, suspende y reactiva comercios. |
| `backup.sh` | Queda como `slatt-backup`. Todas las noches copia cada comercio y la configuración, guarda 14 días y, si se configura, sube la copia a Backblaze con rclone. |
| `LEEME.md` | Guía paso a paso para ponerlo en marcha. |

**No se probaron en un servidor real**: el entorno donde trabajo no permite
bajar MongoDB. La primera instalación hay que hacerla con cuidado y corregir lo
que falle.

## 3. Ajustes para Argentina

- **Perfil de IVA argentino** (`api/src/json/tax_profiles.json`): impuesto
  "IVA", número fiscal "CUIT" (acepta `20-12345678-9` o `20123456789`), precios
  con IVA incluido y resumen por alícuota. Antes Argentina caía en el perfil
  genérico ("Tax", "Tax No.", precios sin impuesto).
- **Alícuotas con nombre argentino** (`api/src/json/countries.json`): "IVA 0%",
  "IVA 21%", "IVA 10,5%" e "IVA 27%" en vez de "21% Tax". Aplica a comercios
  nuevos; los existentes conservan sus nombres.
- **Medios de pago**: los comercios argentinos nuevos arrancan con Efectivo,
  Tarjeta, **Transferencia** y **Mercado Pago**. Los dos últimos son medios de
  pago comunes que el comercio puede editar o desactivar.
- **Tickets**: el ticket impreso dice "IVA" y "CUIT" para comercios argentinos
  (`api/src/helpers/receipt-design.js`).
- Tests agregados. Corrí los tests de la API: los 65 de impuestos, medios de
  pago y etiquetas por país pasan. En la suite completa fallan 48 tests, los
  mismos 48 que fallan sin mis cambios (necesitan MongoDB, navegador o
  paquetes que en este entorno no se pudieron instalar).

## 4. Lo que revisé y queda pendiente (código)

- **ARCA (factura electrónica)**: queda afuera por ahora, por decisión tuya.
- Textos: el español está traducido en un 97% aproximadamente, pero en español
  neutro. Falta pasarlo a términos de acá (remito, comprobante, condición frente
  al IVA).
- Ocultar funciones de India y de restaurante que no sirven acá.
- Confirmar que los montos se vean como `$ 1.234,56`.
- Terminar de reemplazar la marca Posnic por Slatt.
- Prueba de carga en el servidor real.
