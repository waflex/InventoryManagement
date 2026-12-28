#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--nginx" ) ]]; then echo "Uso: bash deploy-demo.sh [--nginx]"; exit 1; fi
command -v docker >/dev/null || { echo "Se requiere Docker Engine."; exit 1; }
docker compose version >/dev/null || { echo "Se requiere Docker Compose v2."; exit 1; }
command -v openssl >/dev/null || { echo "Se requiere openssl."; exit 1; }
if [[ ! -f .demo.env ]]; then
  {
    printf 'DB_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    printf 'DB_ROOT_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    printf 'SESSION_SECRET=%s\n' "$(openssl rand -hex 32)"
    printf 'DEMO_PORT=4015\n'
  } > .demo.env
fi
chmod 600 .demo.env
compose=(docker compose --env-file .demo.env -f compose.demo.yml -p jrt-inventory-demo)
# Start the database first and obtain its public CA out-of-band via Docker.
# Never enable insecure server key retrieval or copy private keys.
"${compose[@]}" up -d --wait db
mkdir -p .demo-certs
ca_tmp=$(mktemp .demo-certs/ca.XXXXXX)
trap 'rm -f "$ca_tmp"' EXIT
"${compose[@]}" exec -T db cat /var/lib/mysql/ca.pem > "$ca_tmp"
openssl x509 -in "$ca_tmp" -checkend 0 -noout
chmod 644 "$ca_tmp"
mv -f "$ca_tmp" .demo-certs/mysql-ca.pem
"${compose[@]}" up -d --build --wait --no-deps --force-recreate app
"${compose[@]}" ps
printf '\nDemo preparada. Usa el puerto de .demo.env en el proxy HTTPS para /inventario/; no abras el puerto MySQL.\nConsulta README.md para Nginx y TLS.\n'

if [[ ${1:-} == "--nginx" ]]; then bash configure-nginx-demo.sh; fi
