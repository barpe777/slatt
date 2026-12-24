#!/bin/bash
#
# Instala Slatt en un VPS Ubuntu 24.04. Cada comercio corre por separado
# (servicio slatt@<comercio>), con su base de datos, sus claves y su propio
# subdominio (ej. honeywhale.slatt.com.ar). Los comercios se dan de alta
# después, con slatt-alta.
#
# Uso (como root, en el servidor recién creado):
#   DOMINIO=slatt.com.ar EMAIL=tu@correo.com bash instalar-servidor.sh
#
# Se puede volver a correr: no toca datos ni claves. Para actualizar Slatt
# conviene slatt-actualizar, que antes trae la última versión de este script.
#
set -euo pipefail

DOMINIO="${DOMINIO:?Falta DOMINIO, ej: DOMINIO=slatt.com.ar}"
EMAIL="${EMAIL:?Falta EMAIL para los avisos del certificado HTTPS}"
REPO="${REPO:-https://github.com/barpe777/slatt.git}"
RAMA="${RAMA:-main}"
APP_USER=slatt
APP_DIR=/opt/slatt
ETC=/etc/slatt
DATOS=/var/lib/slatt
ZONA=America/Argentina/Buenos_Aires
AQUI="$(cd "$(dirname "$0")" && pwd)"

paso() { echo; echo "==> $*"; }
info() { echo "    $*"; }
frenar() { echo; echo "  FRENADO: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || frenar "corrélo con sudo o como root"
. /etc/os-release
[ "${ID:-}" = ubuntu ] || frenar "esto es para Ubuntu 24.04 (encontré ${PRETTY_NAME:-otro})"

# La hora del servidor es la de los comercios: los reportes del día y el horario
# de las copias dependen de eso.
timedatectl set-timezone "$ZONA"

# ------------------------------------------------------------ memoria de respaldo
paso "Memoria de intercambio (swap)"
# En un servidor chico, compilar mientras corren los comercios y MongoDB va justo.
# 2 GB de swap evitan que el sistema mate procesos en un pico.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -qw vm.swappiness=10; echo 'vm.swappiness=10' > /etc/sysctl.d/99-slatt.conf
  info "swap de 2 GB creado"
else
  info "ya había swap"
fi

# ------------------------------------------------------------------- paquetes
paso "Instalando paquetes"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl gnupg git ca-certificates ufw fail2ban nginx certbot \
  python3-certbot-nginx unattended-upgrades jq >/dev/null

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
  echo "deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq && apt-get install -y -qq nodejs >/dev/null
fi
info "node $(node --version)"

if ! command -v mongod >/dev/null; then
  curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | gpg --dearmor --yes -o /usr/share/keyrings/mongodb-server-8.0.gpg
  echo "deb [ arch=amd64,arm64 signed-by=/usr/share/keyrings/mongodb-server-8.0.gpg ] https://repo.mongodb.org/apt/ubuntu ${UBUNTU_CODENAME:-noble}/mongodb-org/8.0 multiverse" > /etc/apt/sources.list.d/mongodb-org-8.0.list
  apt-get update -qq && apt-get install -y -qq mongodb-org >/dev/null
fi

# MongoDB solo escucha dentro del servidor y usa poca memoria (servidor chico).
if ! grep -q 'cacheSizeGB' /etc/mongod.conf; then
  sed -i 's/^  bindIp:.*/  bindIp: 127.0.0.1/' /etc/mongod.conf
  sed -i '/^storage:/a\  wiredTiger:\n    engineConfig:\n      cacheSizeGB: 0.25' /etc/mongod.conf
fi
systemctl enable --now mongod >/dev/null 2>&1; sleep 3
systemctl is-active --quiet mongod || frenar "MongoDB no arrancó (journalctl -u mongod -n 50)"
info "MongoDB andando, solo en 127.0.0.1"

# ---------------------------------------------------------------------- código
paso "Bajando Slatt"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "$DATOS" --shell /usr/sbin/nologin "$APP_USER"
if [ -d "$APP_DIR/.git" ]; then
  # Con el usuario slatt: la carpeta es suya y git no deja que la toque otro.
  sudo -u "$APP_USER" -H git -C "$APP_DIR" fetch --quiet --depth 1 origin "$RAMA"
  sudo -u "$APP_USER" -H git -C "$APP_DIR" reset --hard --quiet FETCH_HEAD
  info "actualizado a lo último de $RAMA"
else
  git clone --quiet --branch "$RAMA" --depth 1 "$REPO" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

# El package-lock de Posnic apunta a un espejo de npm en China: se baja del oficial.
paso "Compilando (en un servidor chico tarda varios minutos)"
LOG=/var/log/slatt-compilar.log
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && npm --prefix api ci --omit=dev --no-audit --no-fund --replace-registry-host=registry.npmmirror.com" > "$LOG" 2>&1 \
  || frenar "no se pudieron instalar los paquetes de la API (mirá $LOG)"
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR/frontend' && npm ci --no-audit --no-fund && NODE_OPTIONS=--max-old-space-size=768 npx gulp build" >> "$LOG" 2>&1 \
  || frenar "no se pudo compilar la pantalla (mirá $LOG)"
[ -f "$APP_DIR/frontend/public/login.html" ] || frenar "el frontend no se compiló"

# ---------------------------------------------------------- configuración
paso "Configuración"
mkdir -p "$ETC/nginx" "$ETC/comercios"
# Lo común a todos los comercios. Lo de cada uno (puerto, base y claves) está en
# comercios/<comercio>.env y lo crea slatt-alta.
cat > "$ETC/slatt.env" <<ENV
NODE_ENV=production
HOST=127.0.0.1
TZ=$ZONA
JWT_EXPIRES_IN=30d
JWT_COOKIE_EXPIRES_IN=30
DOMINIO=$DOMINIO
SLATT_DIRECCION_LOCALES=https://{id}.$DOMINIO
ENV
echo "$EMAIL" > "$ETC/email"
chown -R root:"$APP_USER" "$ETC"; chmod 750 "$ETC" "$ETC/comercios"; chmod 640 "$ETC/slatt.env"
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$DATOS/uploads"

cat > /etc/systemd/system/slatt@.service <<UNIT
[Unit]
Description=Slatt (%i)
After=network.target mongod.service
Wants=mongod.service

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/api
EnvironmentFile=$ETC/slatt.env
EnvironmentFile=$ETC/comercios/%i.env
ExecStart=$(command -v node) --max-old-space-size=384 server.js
Restart=always
RestartSec=5
# Al apagarse termina lo que está en curso, pero el proceso no se cierra solo.
TimeoutStopSec=10
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload

# -------------------------------------------------------------------- nginx
paso "nginx"
# Los intentos de clave los limita Slatt (20 fallidos cada 10 minutos por dirección).
cat > /etc/nginx/conf.d/slatt-base.conf <<'NGX'
server_tokens off;
client_max_body_size 20m;
NGX
grep -q "include $ETC/nginx/\*.conf" /etc/nginx/nginx.conf || \
  sed -i "/include \/etc\/nginx\/sites-enabled\/\*;/a\\	include $ETC/nginx/*.conf;" /etc/nginx/nginx.conf
rm -f /etc/nginx/sites-enabled/default
cat > "$ETC/nginx/proxy.inc" <<'INC'
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_read_timeout 300s;
INC
# Cualquier dirección que no sea un comercio: no responde nada.
cat > /etc/nginx/conf.d/slatt-default.conf <<'NGX'
server { listen 80 default_server; server_name _; return 444; }
NGX
nginx -t -q
systemctl enable --quiet nginx; systemctl reload-or-restart nginx

# ------------------------------------------------------- firewall y seguridad
paso "Firewall y seguridad"
ufw --force reset >/dev/null
ufw default deny incoming >/dev/null; ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null; ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null
info "abierto solo: SSH, 80 y 443"
systemctl enable --now fail2ban >/dev/null 2>&1
echo 'APT::Periodic::Update-Package-Lists "1"; APT::Periodic::Unattended-Upgrade "1";' > /etc/apt/apt.conf.d/20auto-upgrades
info "actualizaciones de seguridad automáticas activadas"
if [ -s /root/.ssh/authorized_keys ]; then
  sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
  rm -f /etc/ssh/sshd_config.d/50-cloud-init.conf
  systemctl reload ssh 2>/dev/null || true
  info "SSH solo con llave"
else
  info "OJO: no hay llave SSH cargada; SSH sigue aceptando contraseña"
fi

# --------------------------------------------------------------- herramientas
paso "Herramientas"
install -m 755 "$AQUI/alta-comercio.sh" /usr/local/bin/slatt-alta
install -m 755 "$AQUI/backup.sh" /usr/local/bin/slatt-backup
cat > /usr/local/bin/slatt-actualizar <<ACT
#!/bin/bash
# Trae la última versión de Slatt y la instala. No toca datos ni claves.
set -euo pipefail
[ "\$(id -u)" = 0 ] || { echo "corrélo con sudo"; exit 1; }
/usr/local/bin/slatt-backup
git -C "$AQUI" fetch --quiet --depth 1 origin "$RAMA"
git -C "$AQUI" reset --hard --quiet FETCH_HEAD
DOMINIO="$DOMINIO" EMAIL="$EMAIL" REPO="$REPO" RAMA="$RAMA" exec bash "$AQUI/instalar-servidor.sh"
ACT
chmod 755 /usr/local/bin/slatt-actualizar
echo "30 3 * * * root /usr/local/bin/slatt-backup >> /var/log/slatt-backup.log 2>&1" > /etc/cron.d/slatt-backup

# ----------------------------------------------- reiniciar los comercios activos
slatt-alta --reiniciar || frenar "algún comercio no arrancó (journalctl -u 'slatt@*' -n 50)"

cat <<FIN

  ───────────────────────────────────────────────────────────
   Slatt está instalado.
   Dar de alta un comercio:   slatt-alta honeywhale
   Ver los comercios:         slatt-alta --lista
   Ver qué pasa en uno:       journalctl -u slatt@honeywhale -f
   Actualizar Slatt:          slatt-actualizar
  ───────────────────────────────────────────────────────────
FIN
