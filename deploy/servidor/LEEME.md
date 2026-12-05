# Slatt en internet: cómo ponerlo en marcha

Resultado final: un servidor de 1 GB en São Paulo con todos los comercios en un
solo proceso. Cada comercio tiene su base de datos, sus claves y su dirección
(por ejemplo `https://honeywhale.slatt.com.ar`).

Archivos de esta carpeta:

| Archivo | Para qué |
|---|---|
| `instalar-servidor.sh` | Instala todo en el servidor. Se vuelve a correr para actualizar Slatt. |
| `alta-comercio.sh` | Queda instalado como `slatt-alta`: alta, suspensión y reactivación de comercios. |
| `backup.sh` | Queda instalado como `slatt-backup`. Corre solo todas las noches. |

> **Estado:** los scripts todavía no se probaron en un servidor real (en mi
> entorno no se puede bajar MongoDB). La primera instalación la hacemos juntos
> y corrijo lo que haga falta.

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
3. Ubicación: **São Paulo**. Sistema: **Ubuntu 24.04**. Plan: el de **1 GB**.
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

Tarda unos 10 a 15 minutos la primera vez.

## 6. Dar de alta el primer comercio

```
slatt-alta honeywhale
```

Entrá enseguida a `https://honeywhale.slatt.com.ar` y completá el asistente
(crea el comercio y su usuario administrador). Hasta que lo completes,
cualquiera que entre a esa dirección podría hacerlo.

Otros comandos:

```
slatt-alta --lista
slatt-alta --suspender honeywhale    # por ejemplo, si no pagó el abono
slatt-alta --reactivar honeywhale
```

## 7. Backups fuera del servidor

Todas las noches se guarda una copia de cada comercio en el servidor (14 días).
Para que además se suba afuera (recomendado):

1. Creá una cuenta gratis en Backblaze B2 (10 GB gratis) y un "bucket" privado.
2. En el servidor: `apt install rclone && rclone config`, creá un destino
   llamado **externo** de tipo B2 con las claves de Backblaze.
3. Probá: `slatt-backup` tiene que decir "local + externo".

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
- Límite de intentos de login por IP.
- Actualizaciones de seguridad automáticas de Ubuntu.
