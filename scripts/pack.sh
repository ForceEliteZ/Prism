#!/usr/bin/env bash
# Build the Firefox add-on and the downloadable Prism packages.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./package.json').version")"
STAGE="$(mktemp -d)"
OUT="$ROOT/site/downloads"
mkdir -p "$OUT" "$ROOT/dist"

if [ ! -x "$ROOT/node_modules/.bin/web-ext" ]; then
  npm install
fi

npx web-ext build --source-dir extension --artifacts-dir "$ROOT/dist" --overwrite-dest --filename "prism-${VERSION}.zip"
cp "$ROOT/dist/prism-${VERSION}.zip" "$OUT/prism-${VERSION}.xpi"
cp "$ROOT/dist/prism-${VERSION}.zip" "$OUT/prism-${VERSION}.zip"

PKG="$STAGE/Prism-${VERSION}"
mkdir -p "$PKG"
tar -C "$ROOT" \
  --exclude=node_modules \
  --exclude=dist \
  --exclude=.git \
  --exclude=.profile \
  --exclude=.firefox \
  --exclude=site \
  -cf - . | tar -C "$PKG" -xf -
chmod +x "$PKG/prism" "$PKG/scripts/"*.sh "$PKG/scripts/prism.js"
cp "$OUT/prism-${VERSION}.xpi" "$PKG/prism-${VERSION}.xpi"

rm -f "$OUT/Prism-${VERSION}.zip"
(cd "$STAGE" && zip -qr "$OUT/Prism-${VERSION}.zip" "Prism-${VERSION}")
rm -rf "$STAGE"

echo "Packed:"
ls -lh "$OUT"
