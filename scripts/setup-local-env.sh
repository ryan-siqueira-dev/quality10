#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if ! status_check="$(npx supabase status 2>&1)"; then
  if printf '%s' "$status_check" | grep -qi 'permission denied'; then
    echo "Sem acesso ao Docker (socket). Rode este script num terminal com acesso ao Docker," >&2
    echo "ou execute: sudo usermod -aG docker \$USER  (e relogue)." >&2
  else
    echo "Supabase local não está rodando. Execute primeiro: npx supabase start" >&2
  fi
  exit 1
fi

status="$(npx supabase status -o env)"

get() {
  printf '%s\n' "$status" | sed -n "s/^$1=//p" | sed 's/^"//; s/"$//' | head -n 1
}

API_URL="$(get API_URL)"
if [ -z "$API_URL" ]; then
  API_URL="$(get SUPABASE_URL)"
fi
PUBLISHABLE_KEY="$(get PUBLISHABLE_KEY)"
SECRET_KEY="$(get SECRET_KEY)"
ANON_KEY="$(get ANON_KEY)"
SERVICE_ROLE_KEY="$(get SERVICE_ROLE_KEY)"
WEB_KEY="${PUBLISHABLE_KEY:-$ANON_KEY}"
WORKER_KEY="${SECRET_KEY:-$SERVICE_ROLE_KEY}"

if [ -z "$API_URL" ] || [ -z "$WEB_KEY" ] || [ -z "$WORKER_KEY" ]; then
  echo "Não consegui ler API_URL/PUBLISHABLE_KEY/SECRET_KEY de 'supabase status -o env'." >&2
  printf '%s\n' "$status" >&2
  exit 1
fi

cat > apps/web/.env.local <<EOF
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$WEB_KEY
EOF

cat > apps/whatsapp-worker/.env <<EOF
SUPABASE_URL=$API_URL
SUPABASE_SECRET_KEY=$WORKER_KEY
WHATSAPP_MODE=simulation
WHATSAPP_ALLOW_REAL_SEND=false
WHATSAPP_GROUP_JID=
OCR_MODE=internal
SIMULATOR_ENABLED=true
SIMULATOR_PORT=8788
POLL_INTERVAL_MS=2000
EOF

cat > apps/ocr-service/.env <<EOF
OCR_PORT=8787
OCR_HOST=127.0.0.1
OCR_ENGINE=tesseract
OCR_MAX_BYTES=10485760
EOF

echo "Arquivos de ambiente criados:"
echo "  apps/web/.env.local"
echo "  apps/whatsapp-worker/.env"
echo "  apps/ocr-service/.env"
echo
echo "Próximos passos:"
echo "  npx supabase db reset"
echo "  npm run build:shared"
echo "  npm run dev:worker   # terminal 1"
echo "  npm run dev:web      # terminal 2"
echo "  npm run dev:ocr      # terminal 3 (opcional)"
