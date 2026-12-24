#!/bin/bash
#
# Alta, suspensión y reactivación de comercios en Slatt.
#
#   slatt-alta honeywhale               crea el comercio honeywhale.<dominio>
#   slatt-alta --suspender honeywhale   lo corta (por ejemplo, si no pagó)
#   slatt-alta --reactivar honeywhale
#   slatt-alta --reiniciar              reinicia todos los que no están suspendidos
#   slatt-alta --lista
#   slatt-alta --catalogo honeywhale             muestra qué productos cargaría de
#                                                slatt/locales/<nombre>/catalogo
#   slatt-alta --catalogo honeywhale --aplicar   los carga
#
# Cada comercio corre por separado (servicio slatt@<nombre>), con su propia base
# (slatt_<nombre>), sus claves y su configuración (slatt/locales/<nombre>/local.json).
# Si el alta se corta a la mitad, se vuelve a correr y sigue desde donde quedó.
#
set -euo pipefail
ETC=/etc/slatt
APP_DIR=/opt/slatt
APP_USER=slatt
DATOS=/var/lib/slatt
[ "$(id -u)" = 0 ] || { echo "corrélo con sudo"; exit 1; }
. <(grep '^DOMINIO=' $ETC/slatt.env)

comercios() { find "$ETC/comercios" -maxdepth 1 -name '*.env' -printf '%f\n' | sed 's/\.env$//' | sort; }
puerto() { sed -n 's/^PORT=//p' "$ETC/comercios/$1.env"; }
existe() { [ -f "$ETC/comercios/$1.env" ] || { echo "no existe el comercio \"$1\""; exit 1; }; }

# Espera a que el comercio conteste, y que conteste con su propia configuración.
responde() {
  local p; p=$(puerto "$1")
  for _ in $(seq 60); do
    [ "$(curl -s -m 3 "http://127.0.0.1:$p/api/slatt/local" | jq -r '.data.id' 2>/dev/null)" = "$1" ] && return 0
    sleep 1
  done
  echo "  $1 no arrancó: journalctl -u slatt@$1 -n 50"; return 1
}

case "${1:-}" in
  --lista)
    for n in $(comercios); do
      if ! systemctl is-enabled --quiet "slatt@$n"; then e=SUSPENDIDO
      elif systemctl is-active --quiet "slatt@$n"; then e=activo
      else e=CAIDO; fi
      printf '%s\thttps://%s\t%s\n' "$n" "$n.$DOMINIO" "$e"
    done
    exit 0 ;;
  --suspender)
    n="${2:?falta el nombre}"; existe "$n"
    systemctl disable --now --quiet "slatt@$n"; echo "listo: $n suspendido"; exit 0 ;;
  --reactivar)
    n="${2:?falta el nombre}"; existe "$n"
    systemctl enable --now --quiet "slatt@$n"; responde "$n"; echo "listo: $n reactivado"; exit 0 ;;
  --reiniciar)
    mal=0
    for n in $(comercios); do
      systemctl is-enabled --quiet "slatt@$n" || continue
      systemctl restart "slatt@$n"
      if responde "$n"; then echo "    $n andando"; else mal=1; fi
    done
    exit $mal ;;
  --catalogo)
    n="${2:?falta el nombre}"; existe "$n"
    sudo -u "$APP_USER" -H bash -c '
      set -a; . "$1"; . "$2"; set +a
      export SLATT_MONGODB_URI="$MONGODB_URI"
      cd "$3" && exec node slatt/herramientas/catalogo.js cargar "$4" ${5:+"$5"}
    ' _ "$ETC/slatt.env" "$ETC/comercios/$n.env" "$APP_DIR" "$n" "${3:-}"
    exit 0 ;;
  --*) echo "opción desconocida: $1"; exit 1 ;;
esac

N="${1:?Uso: slatt-alta <nombre>   (solo letras minúsculas, números y guiones)}"
[[ "$N" =~ ^[a-z0-9][a-z0-9-]{1,40}$ ]] || { echo "nombre inválido: usá minúsculas, números y guiones"; exit 1; }
[ -f "$APP_DIR/slatt/locales/$N/local.json" ] || {
  echo "no hay configuración para \"$N\" (falta slatt/locales/$N/local.json). Hay: $(ls "$APP_DIR/slatt/locales" | tr '\n' ' ')"; exit 1; }
HOST="$N.$DOMINIO"
CONF="$ETC/comercios/$N.env"

# ------------------------------------------------------ puerto, base y claves propias
if [ ! -f "$CONF" ]; then
  PUERTO=$( (echo 3000; sed -n 's/^PORT=//p' "$ETC"/comercios/*.env 2>/dev/null || true) | sort -n | tail -1)
  PUERTO=$((PUERTO + 1))
  h() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }
  tmp=$(mktemp "$ETC/comercios/.nuevo.XXXX")
  cat > "$tmp" <<ENV
SLATT_LOCAL=$N
PORT=$PUERTO
MONGODB_URI=mongodb://127.0.0.1:27017/slatt_${N//-/_}
POSNIC_UPLOADS_DIR=$DATOS/uploads/$N
JWT_SECRET=$(h 48)
SESSION_SECRET=$(h 48)
ENCRYPTION_KEY=$(h 16)
ENCRYPTION_IV=$(h 8)
KIOSK_API_KEY=$(h 32)
POSNIC_KEY=$(h 24)
POSNIC_SECRET=$(h 24)
ENV
  chown root:"$APP_USER" "$tmp"; chmod 640 "$tmp"; mv "$tmp" "$CONF"
fi
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$DATOS/uploads/$N"

# ------------------------------------------------------------ usuario administrador
# Se crea acá, antes de que la dirección exista en internet: así nadie puede
# adelantarse y completar el asistente inicial. Si la base ya tiene un comercio,
# no pregunta ni toca nada.
sudo -u "$APP_USER" -H bash -c '
  set -a; . "$1"; . "$2"; set +a
  export SLATT_MONGODB_URI="$MONGODB_URI"
  cd "$3" && exec node slatt/herramientas/crear-comercio.js "$4"
' _ "$ETC/slatt.env" "$CONF" "$APP_DIR" "$N"

systemctl enable --now --quiet "slatt@$N"
responde "$N"

# --------------------------------------------------------------------------- nginx
# Si ya está no se pisa: certbot le agrega lo del certificado.
if [ ! -f "$ETC/nginx/$N.conf" ]; then
  cat > "$ETC/nginx/$N.conf" <<NGX
server {
    listen 80;
    server_name $HOST;
    # Suspendido, o reiniciando por una actualización.
    error_page 502 504 =503 @pausa;
    location @pausa {
        default_type "text/html; charset=utf-8";
        return 503 "<h1>Este local no está disponible en este momento</h1><p>Probá de nuevo en un minuto.</p>";
    }
    location / {
        proxy_pass http://127.0.0.1:$(puerto "$N");
        include $ETC/nginx/proxy.inc;
    }
}
NGX
fi
nginx -t -q && systemctl reload nginx

# Certificado HTTPS para este subdominio (el DNS ya tiene que apuntar al servidor).
if ! certbot --nginx --non-interactive --agree-tos --redirect --keep-until-expiring -m "$(cat $ETC/email)" -d "$HOST"; then
  echo
  echo "  OJO: $N está creado, pero falta el certificado HTTPS y sin eso no se puede entrar."
  echo "  ¿El DNS de $HOST ya apunta a este servidor? Cuando apunte, corré de nuevo: slatt-alta $N"
  exit 1
fi

echo
echo "  Comercio listo: https://$HOST"
