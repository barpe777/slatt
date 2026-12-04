#!/bin/bash
#
# Alta, suspensión y reactivación de comercios en Slatt.
#
#   slatt-alta honeywhale            crea el comercio honeywhale.<dominio>
#   slatt-alta --suspender honeywhale   lo corta (por ejemplo, si no pagó)
#   slatt-alta --reactivar honeywhale
#   slatt-alta --lista
#
# Cada comercio tiene su propia base (slatt_<nombre>) y sus propias claves.
#
set -euo pipefail
ETC=/etc/slatt
REG=$ETC/comercios.json
. <(grep '^DOMINIO=' $ETC/slatt.env)
[ "$(id -u)" = 0 ] || { echo "corrélo con sudo"; exit 1; }

guardar() { # escribe el registro de forma atómica
  local tmp; tmp=$(mktemp "$ETC/.comercios.XXXX")
  cat > "$tmp"; chmod 640 "$tmp"; chown root:slatt "$tmp"; mv "$tmp" "$REG"
}

case "${1:-}" in
  --lista)
    jq -r '.shops[] | "\(.subdomain)\t\(.host)\t\(if .suspended then "SUSPENDIDO" else "activo" end)"' "$REG"; exit 0 ;;
  --suspender|--reactivar)
    n="${2:?falta el nombre}"; v=$([ "$1" = --suspender ] && echo true || echo false)
    jq --arg n "$n" --argjson v "$v" '(.shops[] | select(.subdomain==$n)) |= (.suspended=$v | .suspendedReason=(if $v then "Servicio suspendido" else null end))' "$REG" | guardar
    echo "listo: $n $( [ "$v" = true ] && echo suspendido || echo reactivado ) (tarda hasta 1 minuto)"; exit 0 ;;
esac

N="${1:?Uso: slatt-alta <nombre>   (solo letras minúsculas, números y guiones)}"
[[ "$N" =~ ^[a-z0-9][a-z0-9-]{1,40}$ ]] || { echo "nombre inválido: usá minúsculas, números y guiones"; exit 1; }
HOST="$N.$DOMINIO"
jq -e --arg n "$N" '.shops[] | select(.subdomain==$n)' "$REG" >/dev/null && { echo "$N ya existe"; exit 1; }

h() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }
jq --arg n "$N" --arg host "$HOST" --arg db "slatt_${N//-/_}" \
   --arg jwt "$(h 48)" --arg ses "$(h 48)" --arg ek "$(h 16)" --arg iv "$(h 8)" --arg kio "$(h 32)" \
   '.shops += [{subdomain:$n, host:$host, tenantDb:$db, suspended:false,
     secrets:{JWT_SECRET:$jwt, SESSION_SECRET:$ses, ENCRYPTION_KEY:$ek, ENCRYPTION_IV:$iv, KIOSK_API_KEY:$kio}}]' \
   "$REG" | guardar

cat > "$ETC/nginx/$N.conf" <<NGX
server {
    listen 80;
    server_name $HOST;
    location ~* /(login|auth) {
        limit_req zone=slatt_login burst=10 nodelay;
        proxy_pass http://127.0.0.1:6000;
        include /etc/slatt/nginx/proxy.inc;
    }
    location / {
        proxy_pass http://127.0.0.1:6000;
        include /etc/slatt/nginx/proxy.inc;
    }
}
NGX
[ -f "$ETC/nginx/proxy.inc" ] || cat > "$ETC/nginx/proxy.inc" <<'INC'
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_read_timeout 300s;
INC
nginx -t -q && systemctl reload nginx

# Certificado HTTPS para este subdominio (el DNS ya tiene que apuntar al servidor).
certbot --nginx --non-interactive --agree-tos --redirect -m "$(cat $ETC/email)" -d "$HOST" \
  || echo "OJO: no se pudo sacar el certificado. ¿El DNS de $HOST apunta a este servidor? Reintentá con: certbot --nginx -d $HOST"

cat <<FIN

  Comercio creado: https://$HOST
  Entrá YA y completá el asistente inicial (crea el comercio y el usuario admin):
  hasta que lo completes, cualquiera que entre a esa dirección podría hacerlo.
FIN
