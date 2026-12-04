# Lo que tenés que hacer vos

Estas son las cosas que no puedo hacer yo, porque piden tu tarjeta, tu clave
fiscal, tu cuenta o una decisión tuya. En orden:

## Ya mismo

1. **Darme acceso para pushear a GitHub**: entrá a
   https://claude.ai/connect-github e instalá la app de Claude en
   `barpe777/slatt`.
2. **Revisar y aprobar el pull request** con los scripts del servidor y los
   ajustes para Argentina (te paso el link cuando esté).
3. **Subir lo de Honeywhale desde tu PC** (PAPU_PC). Si ya se aprobó el pull
   request, antes de pushear corré `git pull` en tu PC para traer esos cambios.

## Para tener el servidor

4. **Comprar el dominio**: `slatt.com.ar` en https://nic.ar (con clave fiscal
   de ARCA) o `slatt.com` en Cloudflare.
5. **Crear el servidor en Vultr**: São Paulo, Ubuntu 24.04, plan de 1 GB, con
   tu llave SSH (los pasos están en `deploy/servidor/LEEME.md`, paso 3).
6. **Apuntar el dominio al servidor**: registros `A` para `@` y `*` con la IP.
7. **Pasarme la IP** y hacemos juntos la instalación y el alta de Honeywhale.
8. **Crear una cuenta gratis en Backblaze B2** para guardar los backups fuera
   del servidor.

## Decisiones para venderlo

9. **ARCA**: decidir si nos conectamos directo (gratis, más trabajo, un
   certificado por CUIT de cada comercio) o con un servicio intermediario (pago
   mensual, más rápido). Ayuda saber si tus clientes son monotributistas o
   responsables inscriptos.
10. **Avisar a los clientes** que si el local se queda sin internet no puede
    facturar (conviene tener datos del celular como respaldo).
11. **Términos del servicio**: precio del abono, qué pasa si no pagan (el
    sistema permite suspender un comercio) y una consulta corta con un abogado
    sobre el contrato y la licencia AGPL.
12. **Mantener el código publicado**: la AGPL pide que tus clientes puedan
    acceder al código de la versión que usan. Con el repo público y al día
    alcanza.
