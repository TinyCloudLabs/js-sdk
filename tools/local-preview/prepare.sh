#!/bin/sh
set -eu
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$(uname -s):$(uname -m)" = Linux:x86_64 ] || fail 'Use a Linux x86_64 machine for this preview (no bundled arm64 Chromium).'
node -e 'process.exit(+process.versions.node.split(".")[0] < 22 ? 1 : 0)' 2>/dev/null || fail 'Install Node.js 22+ with npm, then rerun prepare.sh.'
for cmd in npm curl tar xz sha256sum ldd getconf; do command -v "$cmd" >/dev/null || fail "Install $cmd, then rerun prepare.sh."; done
command -v flock >/dev/null && setpriv --pdeathsig KILL /bin/true 2>/dev/null ||
  fail 'Install util-linux with flock and setpriv --pdeathsig, then rerun.'
getconf GNU_LIBC_VERSION 2>/dev/null | awk '{ split($2,v,"."); ok = $1 == "glibc" && (v[1] > 2 || (v[1] == 2 && v[2] >= 34)) } END { exit !ok }' ||
  fail 'The local node needs glibc 2.34+. Use a newer glibc-based Linux image.'
libs=$(/sbin/ldconfig -p 2>/dev/null) || fail 'Install glibc and its ldconfig tool, then rerun prepare.sh.'
for pair in libnss3.so:libnss3 libnspr4.so:libnspr4 libexpat.so.1:libexpat1 libfontconfig.so.1:libfontconfig1 libfreetype.so.6:libfreetype6; do
  printf '%s\n' "$libs" | grep -q "${pair%:*} .*x86-64" || fail "Chromium needs ${pair%:*}; install ${pair#*:} (Debian/Ubuntu package), then rerun."
done
cd "$(dirname "$0")"
kit=$PWD
mkdir -p .runtime
for abandoned in .runtime/setup-[1-9]*.*; do
  [ -d "$abandoned" ] || continue
  pid=${abandoned#.runtime/setup-}; pid=${pid%%.*}
  case "$pid" in *[!0-9]*) continue;; esac
  kill -0 "$pid" 2>/dev/null || (flock -n 9 && rm -rf -- "$abandoned") 9<"$abandoned" 2>/dev/null || :
done
stage=$(mktemp -d "$kit/.runtime/setup-$$.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 1' HUP INT TERM
exec 9<"$stage"
flock -n 9
asset=tinycloud-node-x86_64-unknown-linux-gnu
curl --disable --proto '=https' --tlsv1.2 -fsSL --max-time 120 \
  "https://github.com/TinyCloudLabs/tinycloud-node/releases/download/v1.26.61/$asset.tar.xz" -o "$stage/node.tar.xz"
printf '%s  %s\n' 2749257fd31bcedd77cc850d1a68c3eb9b08f57997e30f4d51afb1053268afbd "$stage/node.tar.xz" | sha256sum -c
tar -xJOf "$stage/node.tar.xz" "$asset/tinycloud-node" > "$stage/tinycloud-node"
chmod 700 "$stage/tinycloud-node"
rm "$stage/node.tar.xz"
curl --disable --proto '=https' --tlsv1.2 -fsSL --max-time 120 \
  https://registry.npmjs.org/@sparticuz/chromium/-/chromium-143.0.4.tgz -o "$stage/chromium.tgz"
printf '%s  %s\n' d69d6790c17a62b70dc3e8acfd774b6c1f780f229e5601f50264dbc434b5cf94 "$stage/chromium.tgz" | sha256sum -c
tar -xzOf "$stage/chromium.tgz" package/bin/chromium.br > "$stage/chromium.br"
rm "$stage/chromium.tgz"
cp package.json package-lock.json runtime.mjs static.mjs diagnostics.mjs chromium.sh "$stage/"
mkdir "$stage/home"
cd "$stage"
env -i HOME="$PWD/home" PATH="$PATH" npm ci --userconfig /dev/null --globalconfig "$PWD/home/npm-global.conf" --ignore-scripts --no-audit --no-fund
rm -rf home
node -e 'const fs=require("node:fs"); require("node:stream/promises").pipeline(fs.createReadStream("chromium.br"),require("node:zlib").createBrotliDecompress(),fs.createWriteStream("chromium",{mode:0o700})).catch(e=>{console.error(e.message);process.exitCode=1;})'
rm chromium.br
for binary in ./chromium ./tinycloud-node; do
  dependencies=$(ldd "$binary" 2>&1) || fail "$binary cannot load: $dependencies"
  if printf '%s\n' "$dependencies" | grep -q 'not found'; then fail "Install these system dependencies and rerun: $(printf '%s\n' "$dependencies" | grep 'not found')"; fi
done
# Build only the bundled example here. An outside app supplies its own finished files.
cp "$kit/notes/"*.js "$kit/client.mjs" .
cp "$kit/notes-preview/main.js" preview-entry.js
cp "$kit/notes-preview/check.mjs" .
for variant in published preview; do
  entry=main.js; [ "$variant" = published ] || entry=preview-entry.js
  node_modules/@esbuild/linux-x64/bin/esbuild "$entry" --bundle --format=esm --minify --outfile="$variant/app.js" --log-level=error
  cp "$kit/notes/index.html" "$variant/index.html"
done
rm main.js preview-entry.js notes.js manifest.js client.mjs
cd "$kit/.runtime"
install=install.${stage##*.}
mv -T "$stage" "$install"
ln -s "$install" "$install.link"
mv -Tf "$install.link" current
printf '%s\n' 'Preview kit prepared. Run: node preview.mjs'
