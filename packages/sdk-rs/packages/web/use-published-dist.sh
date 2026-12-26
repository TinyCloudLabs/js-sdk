#!/bin/sh
# The release build sets WEB_SDK_WASM_PUBLISHED_DIST to the dist npm already serves for this version
# (.github/scripts/shared-wasm.mjs). A rebuild need not be byte-identical to it, so the packages that inline the WASM
# take the published one.
set -e
if [ -n "$WEB_SDK_WASM_PUBLISHED_DIST" ]; then
  test -f "$WEB_SDK_WASM_PUBLISHED_DIST/index.js"
  rm -rf dist
  cp -R "$WEB_SDK_WASM_PUBLISHED_DIST" dist
  echo "Using the published dist from $WEB_SDK_WASM_PUBLISHED_DIST"
fi
