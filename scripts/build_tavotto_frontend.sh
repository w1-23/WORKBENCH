#!/bin/sh
# SPDX-License-Identifier: AGPL-3.0-only
# Build the pinned upstream controls in a staging tree, never edit upstream.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
upstream=$(CDPATH= cd -- "${1:?usage: sh scripts/build_tavotto_frontend.sh TAVOTTO_TREE [STAGING_WEB]}" && pwd)
python3 -B "$root/scripts/fetch_tavotto.py" "$upstream"
python3 -B "$root/frontend/verify-upstream.py" "$upstream"
expected=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "$root/TAVOTTO_UPSTREAM.lock.json")
web=${2:-"$root/.workbench-dev/build-tavotto-web-$expected/web"}
mkdir -p "$web"
web=$(CDPATH= cd -- "$web" && pwd)
[ "$web" != "$upstream/web" ]
cp "$upstream/web/package.json" "$upstream/web/pnpm-lock.yaml" "$web/"
for item in src scripts; do
  mkdir -p "$web/$item"
  cp -R "$upstream/web/$item/." "$web/$item/"
done
if [ ! -e "$web/../src" ]; then ln -s "$upstream/src" "$web/../src"; fi
if [ ! -e "$web/../packaging" ]; then ln -s "$upstream/packaging" "$web/../packaging"; fi
cp "$upstream/web/vite.config.ts" "$web/vite.upstream.config.ts"
cp "$upstream/web/tsconfig.app.json" "$web/"
python3 -B "$root/frontend/enable-cancel.py" "$web"
python3 -B "$root/frontend/enable-selection.py" "$web"
python3 -B "$root/frontend/enable-ticks.py" "$web"
python3 -B "$root/frontend/enable-legend.py" "$web"
python3 -B "$root/frontend/enable-rich-text.py" "$web"
python3 -B "$root/frontend/enable-related.py" "$web"
cp "$root/frontend/figure-text-entry.tsx" "$root/frontend/related-entry.tsx" "$root/frontend/native-panels.tsx" "$root/frontend/remote-native.ts" "$root/frontend/legend-binding-entry.tsx" "$root/frontend/legend-layout.tsx" "$root/frontend/legend-entry.tsx" "$root/frontend/remote-typography.tsx" "$root/frontend/tick-entry.tsx" "$root/frontend/selection-entry.tsx" "$root/frontend/typography-entry.tsx" "$root/frontend/typography.css" "$root/frontend/vite.config.mjs" "$web/"
cd "$web"
"${PNPM_BIN:-pnpm}" install --frozen-lockfile --ignore-scripts
printf '%s\n' '{"extends":"./tsconfig.app.json","include":["typography-entry.tsx","src/vite-env.d.ts"]}' > tsconfig.workbench.json
"${PNPM_BIN:-pnpm}" exec tsc -p tsconfig.workbench.json
"${PNPM_BIN:-pnpm}" exec vite build --config vite.config.mjs
out="$root/wb/web/static/tavotto-editor"
mkdir -p "$out"
for item in editor.css editor.mjs; do
  test -s "dist/$item"
  tmp=$(mktemp "$out/.${item}.XXXXXXXX")
  { printf '%s\n' '/*! SPDX-License-Identifier: AGPL-3.0-only | Tavotto contributors | See upstream-ui.md */'; cat "dist/$item"; } > "$tmp"
  chmod 644 "$tmp"
  mv -f -- "$tmp" "$out/$item"
done
