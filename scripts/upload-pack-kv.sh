#!/bin/sh
# Upload a signed rule pack to Workers KV with a content-hash ETag. Usage: scripts/upload-pack-kv.sh [file]
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
FILE=$(cd "$(dirname "${1:-$ROOT/dist-pack/pack.json}")" && pwd)/$(basename "${1:-$ROOT/dist-pack/pack.json}")
[ -f "$FILE" ] || { echo "no such file: $FILE" >&2; exit 1; }
ETAG=$(shasum -a 256 "$FILE" | cut -c1-32)
cd "$ROOT/worker"
npx wrangler kv key put --binding RULES_KV pack.json --path "$FILE" --metadata "{\"etag\":\"$ETAG\"}" --remote
echo "uploaded $FILE (etag $ETAG)"
