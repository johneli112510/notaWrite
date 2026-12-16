#!/usr/bin/env bash
# Optional: turns on cloud save (R2 + D1) for notaWrite.
#
# You do NOT need this to deploy. Without it the app runs entirely in the
# browser and autosaves there. Run it only if you want scores stored in your
# Cloudflare account and openable from another device.
#
# Safe to run again. Nothing here touches the Cloudflare dashboard.
set -uo pipefail

BUCKET="notawrite-media"
DB="notawrite"
CONFIG="wrangler.jsonc"

# GNU sed and BSD sed disagree about -i; this works on both.
sedi() {
  if sed --version >/dev/null 2>&1; then sed -i "$@"; else sed -i '' "$@"; fi
}

if [ ! -f "$CONFIG" ]; then
  echo "!! Run this from the notaWrite folder (no $CONFIG here)."
  exit 1
fi

echo "==> R2 bucket: $BUCKET"
npx wrangler r2 bucket create "$BUCKET" 2>&1 | sed 's/^/    /' \
  || echo "    (already exists, carrying on)"

echo "==> D1 database: $DB"
OUT=$(npx wrangler d1 create "$DB" 2>&1) || true
echo "$OUT" | sed 's/^/    /'

UUID='[0-9a-f]\{8\}-[0-9a-f]\{4\}-[0-9a-f]\{4\}-[0-9a-f]\{4\}-[0-9a-f]\{12\}'
ID=$(echo "$OUT" | grep -o "$UUID" | head -1)
if [ -z "$ID" ]; then
  # Already existed: ask for it instead.
  ID=$(npx wrangler d1 info "$DB" --json 2>/dev/null | grep -o "$UUID" | head -1)
fi

if [ -z "$ID" ]; then
  echo
  echo "!! Could not read the database id."
  echo "   Run:  npx wrangler d1 info $DB"
  echo "   then put the uuid into $CONFIG by hand and uncomment the two"
  echo "   binding lines. Everything else below has already been done."
  exit 1
fi

echo "==> turning on the bindings in $CONFIG"
sedi 's|// "r2_buckets":|"r2_buckets":|' "$CONFIG"
sedi 's|// "d1_databases":|"d1_databases":|' "$CONFIG"
sedi "s|PASTE_FROM_SETUP|$ID|" "$CONFIG"
rm -f "$CONFIG.bak"
echo "    database_id = $ID"

echo "==> applying schema.sql"
npx wrangler d1 execute "$DB" --remote --file=./schema.sql 2>&1 | sed 's/^/    /'

echo
echo "Done. Deploy with:"
echo "    npx wrangler deploy"
