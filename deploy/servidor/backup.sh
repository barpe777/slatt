#!/bin/bash
#
# Backup diario de Slatt: una copia por comercio + los archivos subidos + la configuración.
# Lo corre cron todas las noches a las 3:30 (hora del servidor).
#
# Guarda 14 días en /var/backups/slatt. Si configuraste un destino externo
# con rclone llamado "externo" (ver la guía), además sube la copia afuera.
#
# Restaurar un comercio:
#   mongorestore --drop --gzip --archive=/var/backups/slatt/FECHA/slatt_honeywhale.gz
#
set -euo pipefail
umask 077
DEST=/var/backups/slatt/$(date +%F)
mkdir -p "$DEST"; chmod 700 /var/backups/slatt

for db in $(mongosh --quiet --eval 'db.adminCommand({listDatabases:1}).databases.map(d=>d.name).filter(n=>n.startsWith("slatt_")).join(" ")'); do
  mongodump --quiet --db "$db" --gzip --archive="$DEST/$db.gz"
done
# Las claves de cada comercio: sin ellas parte de los datos no se pueden leer.
tar -czf "$DEST/config.tar.gz" -C / etc/slatt
# Logos y fotos que subió cada comercio.
tar -czf "$DEST/uploads.tar.gz" -C /var/lib/slatt uploads

find /var/backups/slatt -mindepth 1 -maxdepth 1 -type d -mtime +14 -exec rm -rf {} +

if command -v rclone >/dev/null && rclone listremotes | grep -q '^externo:'; then
  rclone copy "$DEST" "externo:slatt-backups/$(date +%F)" --quiet
  rclone delete "externo:slatt-backups" --min-age 60d --quiet || true
  echo "$(date -Is) backup OK (local + externo)"
else
  echo "$(date -Is) backup OK (solo local: falta configurar destino externo)"
fi
