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
docker compose --env-file .demo.env -f compose.demo.yml -p jrt-inventory-demo up -d --build --wait
docker compose --env-file .demo.env -f compose.demo.yml -p jrt-inventory-demo ps
printf '\nDemo preparada. Usa el puerto de .demo.env en el proxy HTTPS para /inventario/; no abras el puerto MySQL.\nConsulta README.md para Nginx y TLS.\n'

if [[ ${1:-} == "--nginx" ]]; then bash configure-nginx-demo.sh; fi
