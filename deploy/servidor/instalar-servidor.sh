#!/bin/bash
#
# Instala Slatt en un VPS Ubuntu 24.04, en modo multi-comercio:
# un solo proceso atiende a todos los comercios y cada comercio tiene
# su propia base de datos y su propio subdominio (ej. honeywhale.slatt.com.ar).
#
# Uso (como root, en el servidor recién creado):
#   DOMINIO=slatt.com.ar EMAIL=tu@correo.com bash instalar-servidor.sh
#
# Se puede volver a correr para actualizar Slatt: no toca datos ni claves.
#
set -euo pipefail

DOMINIO="${DOMINIO:?Falta DOMINIO, ej: DOMINIO=slatt.com.ar}"
EMAIL="${EMAIL:?Falta EMAIL para los avisos del certificado HTTPS}"
REPO="${REPO:-https://github.com/barpe777/slatt.git}"
RAMA="${RAMA:-main}"
APP_USER=slatt
APP_DIR=/opt/slatt
ETC=/etc/slatt
PUERTO=6000

paso() { echo; echo "==> $*"; }
info() { echo "    $*"; }
frenar() { echo; echo "  FRENADO: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || frenar "corrélo con sudo o como root"
. /etc/os-release
[ "${ID:-}" = ubuntu ] || frenar "esto es para Ubuntu 24.04 (encontré ${PRETTY_NAME:-otro})"

# ------------------------------------------------------------ memoria de respaldo
paso "Memoria de intercambio (swap)"
# Con 1 GB de RAM, compilar el frontend y correr MongoDB juntos no entra.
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
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/slatt --shell /usr/sbin/nologin "$APP_USER"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --quiet origin "$RAMA"
  git -C "$APP_DIR" reset --hard --quiet "origin/$RAMA"
  info "actualizado a lo último de $RAMA"
else
  git clone --quiet --branch "$RAMA" --depth 1 "$REPO" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

paso "Compilando (en un servidor chico tarda varios minutos)"
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && npm --prefix api ci --omit=dev --no-audit --no-fund" >/dev/null
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR/frontend' && npm install --no-audit --no-fund && NODE_OPTIONS=--max-old-space-size=768 npx gulp build" >/dev/null
[ -f "$APP_DIR/frontend/public/login.html" ] || frenar "el frontend no se compiló"

# ---------------------------------------------------------- configuración
paso "Configuración"
mkdir -p "$ETC/nginx"
[ -f "$ETC/comercios.json" ] || echo '{ "shops": [] }' > "$ETC/comercios.json"
if [ ! -f "$ETC/slatt.env" ]; then
  # Valores a nivel proceso: solo para que la configuración arranque.
  # Cada comercio firma y cifra con SUS claves, que están en comercios.json.
  h() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }
  cat > "$ETC/slatt.env" <<ENV
NODE_ENV=production
MONGODB_URI=mongodb://127.0.0.1:27017/slatt_control
SHARD_REGISTRY_FILE=$ETC/comercios.json
SHARD_HOST=127.0.0.1
SHARD_PORT=$PUERTO
DOMINIO=$DOMINIO
JWT_SECRET=$(h 48)
SESSION_SECRET=$(h 48)
ENCRYPTION_KEY=$(h 16)
ENCRYPTION_IV=$(h 8)
ENV
fi
chown -R root:"$APP_USER" "$ETC"; chmod 750 "$ETC"; chmod 640 "$ETC/slatt.env" "$ETC/comercios.json"

cat > /etc/systemd/system/slatt.service <<UNIT
[Unit]
Description=Slatt (todos los comercios)
After=network.target mongod.service
Requires=mongod.service

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/api
EnvironmentFile=$ETC/slatt.env
ExecStart=$(command -v node) --max-old-space-size=384 shard.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ReadWritePaths=$APP_DIR

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable slatt >/dev/null 2>&1
systemctl restart slatt

# -------------------------------------------------------------------- nginx
paso "nginx"
cat > /etc/nginx/conf.d/slatt-base.conf <<'NGX'
# Límite de pedidos por IP al login, además del que trae Slatt.
limit_req_zone $binary_remote_addr zone=slatt_login:10m rate=10r/m;
server_tokens off;
client_max_body_size 20m;
NGX
grep -q "include $ETC/nginx/\*.conf" /etc/nginx/nginx.conf || \
  sed -i "/include \/etc\/nginx\/sites-enabled\/\*;/a\\	include $ETC/nginx/*.conf;" /etc/nginx/nginx.conf
rm -f /etc/nginx/sites-enabled/default
# Cualquier dirección que no sea un comercio: no responde nada.
cat > /etc/nginx/conf.d/slatt-default.conf <<'NGX'
server { listen 80 default_server; server_name _; return 444; }
NGX
nginx -t -q && systemctl reload nginx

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
install -m 755 "$(dirname "$0")/alta-comercio.sh" /usr/local/bin/slatt-alta
install -m 755 "$(dirname "$0")/backup.sh" /usr/local/bin/slatt-backup
echo "30 3 * * * root /usr/local/bin/slatt-backup >> /var/log/slatt-backup.log 2>&1" > /etc/cron.d/slatt-backup
echo "$EMAIL" > "$ETC/email"

sleep 5
systemctl is-active --quiet slatt || frenar "Slatt no arrancó (journalctl -u slatt -n 50)"

cat <<FIN

  ───────────────────────────────────────────────────────────
   Slatt está instalado.
   Para dar de alta un comercio:   slatt-alta honeywhale
   Ver estado:                     systemctl status slatt
   Ver qué pasa:                   journalctl -u slatt -f
   Actualizar Slatt:               volver a correr este script
  ───────────────────────────────────────────────────────────
FIN
