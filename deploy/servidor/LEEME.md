# Slatt en internet: cómo ponerlo en marcha

Resultado final: un servidor en São Paulo donde cada comercio corre por separado
(servicio `slatt@<comercio>`), con su base de datos, sus claves, su configuración
(`slatt/locales/<comercio>/local.json`) y su dirección (por ejemplo
`https://honeywhale.slatt.com.ar`). Si uno se cuelga, los otros siguen andando.

Memoria: unos 170 MB por comercio recién arrancado, más MongoDB. Con 2 GB entran
bien los primeros; al sumar varios más hay que mirar `free -m` y agrandar el plan.

Archivos de esta carpeta:

| Archivo | Para qué |
|---|---|
| `instalar-servidor.sh` | Instala todo en el servidor. Deja `slatt-actualizar` para traer versiones nuevas. |
| `alta-comercio.sh` | Queda instalado como `slatt-alta`: alta, suspensión y reactivación de comercios. |
| `backup.sh` | Queda instalado como `slatt-backup`. Corre solo todas las noches. |

> **Estado:** probados en un Ubuntu 24.04 de prueba (instalación, alta de los
> tres locales, suspensión, actualización, copias y reinicio). Falta probar en el
> servidor real la descarga de Node y MongoDB y el certificado HTTPS.

---

## 1. Subir el código a GitHub

El servidor baja Slatt de `github.com/barpe777/slatt`, rama `main`. Lo que no
esté pusheado no llega al servidor.

## 2. Comprar el dominio

- **slatt.com.ar** en [nic.ar](https://nic.ar): se hace con clave fiscal de
  ARCA. Cuesta unos miles de pesos por año.
- O **slatt.com** en Cloudflare (unos USD 10 por año).

## 3. Crear el servidor (Vultr)

1. Creá una cuenta en vultr.com y cargá la tarjeta.
2. **Deploy → Cloud Compute → Shared CPU**.
3. Ubicación: **São Paulo**. Sistema: **Ubuntu 24.04**. Plan: el de **2 GB**.
4. **SSH Keys → Add**: en la PC, abrí PowerShell y corré
   `ssh-keygen -t ed25519` (Enter a todo), después
   `type $env:USERPROFILE\.ssh\id_ed25519.pub` y pegá lo que sale.
5. Activá **Auto Backups** si querés una copia extra del servidor entero
   (cuesta un 20% más).
6. Anotá la **IP** del servidor.

## 4. Apuntar el dominio al servidor

En el panel DNS del dominio (Cloudflare o el que uses) creá dos registros `A`
con la IP del servidor:

| Tipo | Nombre | Valor |
|---|---|---|
| A | `@` | IP del servidor |
| A | `*` | IP del servidor |

El `*` hace que cualquier comercio nuevo (`loquesea.slatt.com.ar`) ya llegue al
servidor. En Cloudflare dejá la nube **gris** (solo DNS).

## 5. Instalar

Desde PowerShell en tu PC:

```
ssh root@IP_DEL_SERVIDOR
```

Ya dentro del servidor:

```
git clone --depth 1 https://github.com/barpe777/slatt /root/slatt-servidor
cd /root/slatt-servidor/deploy/servidor
DOMINIO=slatt.com.ar EMAIL=tu@correo.com bash instalar-servidor.sh
```

Compilar tarda varios minutos en un servidor chico. Si se corta, se puede volver
a correr.

Para actualizar Slatt más adelante, después de mergear cambios a `main`:

```
slatt-actualizar
```

Primero hace una copia de los datos. Cada comercio queda sin responder unos
segundos mientras se reinicia: conviene hacerlo con los locales cerrados.

## 6. Dar de alta los comercios

```
slatt-alta honeywhale
slatt-alta globaltech
slatt-alta patitas
```

Cada alta pide ahí mismo el usuario y la clave del administrador, y al terminar
muestra la dirección para entrar. El nombre tiene que existir en `slatt/locales/`.
El DNS tiene que apuntar al servidor antes, porque el certificado HTTPS lo
necesita: si falla por eso, se vuelve a correr el mismo comando.

Otros comandos:

```
slatt-alta --lista
slatt-alta --suspender honeywhale    # por ejemplo, si no pagó el abono
slatt-alta --reactivar honeywhale
slatt-alta --reiniciar               # todos los que no están suspendidos
journalctl -u slatt@honeywhale -f    # qué está pasando en uno
```

### Cargar los productos de un comercio

Si el comercio tiene su catálogo en `slatt/locales/<nombre>/catalogo/` (hoy, Honey
Whale), se carga después de actualizar:

```
slatt-actualizar
slatt-alta --catalogo honeywhale              # muestra qué haría
slatt-alta --catalogo honeywhale --aplicar    # lo carga
```

Los productos nuevos entran con costo y stock en 0. A los que ya están (mismo código)
no les cambia el precio, el costo ni el stock. Para armar o renovar el catálogo desde
una PC: `node slatt/herramientas/catalogo.js exportar honeywhale` con Slatt abierto.

## 7. Backups fuera del servidor

Todas las noches se guarda una copia de cada comercio en el servidor (14 días).
Para que además se suba afuera (recomendado):

1. Creá una cuenta gratis en Backblaze B2 (10 GB gratis) y un "bucket" privado.
2. En el servidor: `apt install rclone && rclone config`, creá un destino
   llamado **externo** de tipo B2 con las claves de Backblaze.
3. Probá: `slatt-backup` tiene que decir "local + externo".

Las claves y los archivos subidos (logos, fotos) también están en la copia:
`config.tar.gz` y `uploads.tar.gz`.

Restaurar un comercio:

```
mongorestore --drop --gzip --archive=/var/backups/slatt/FECHA/slatt_honeywhale.gz
```

## Qué deja configurado de seguridad

- HTTPS en cada comercio, con renovación automática.
- MongoDB solo dentro del servidor (no se puede entrar desde internet).
- Firewall: abiertos solo SSH, 80 y 443. fail2ban contra intentos de SSH.
- SSH solo con llave (si cargaste la llave en el paso 3).
- Claves distintas para cada comercio.
- Límite de intentos de clave: 20 fallidos cada 10 minutos por dirección.
- Actualizaciones de seguridad automáticas de Ubuntu.
