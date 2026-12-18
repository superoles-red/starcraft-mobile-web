#!/usr/bin/env bash
# Build a code-only runtime. Emscripten 6.0.12, CMake >=3.20, Ninja and git are required.
set -euo pipefail
out=${1:?usage: build-engine.sh OUTPUT_DIRECTORY [WORK_DIRECTORY]}
work=${2:-"${TMPDIR:-/tmp}/starcraft-web-build"}
mkdir -p "$work" "$out"
out=$(cd "$out" && pwd)
work=$(cd "$work" && pwd)
patch_dir="$(cd "$(dirname "$0")" && pwd)"
src="$work/KopruluSector"
pin=5ff8905b1d0bc6ab52d6563b8ef7b0a75ec40133
if [ ! -d "$src/.git" ]; then
  git init -q "$src"
  git -C "$src" remote add origin https://github.com/n0madic/KopruluSector.git
  git -C "$src" fetch --depth=1 origin "$pin"
  git -C "$src" checkout --detach -q FETCH_HEAD
fi
if [ "$(git -C "$src" rev-parse HEAD)" != "$pin" ]; then
  echo "Unexpected revision in $src" >&2
  exit 1
fi
patches=(skip-tutorial.patch original-touch-console.patch web-launcher.patch web-safe-area.patch web-menu-backdrop.patch web-home.patch web-responsive.patch web-phone-briefing.patch web-phone-custom.patch web-polish-menus.patch web-save-sync.patch web-polish-dialogs.patch web-history-cinema.patch web-credits-back.patch web-file-controls.patch web-pause-menu.patch web-pause-actions.patch web-mission-speed.patch web-menu-type.patch web-hud-type-and-maps.patch web-menu-navigation.patch web-mobile-input.patch web-warcraft-controls.patch web-scattered-hud.patch web-touch-hints.patch web-mobile-refinement.patch web-remastered-ui.patch remastered-ui-export.patch russian-locale-export.patch web-language.patch web-bonus-campaigns.patch web-results-polish.patch web-unicode-notices.patch web-targeted-camera.patch web-volume-curve.patch web-share-build.patch)
patches+=(web-mobile-polish.patch)
patches+=(web-party.patch)
patches+=(web-hud-density.patch)
# Build the expected tree in a separate index. Patches may update the same lines in sequence.
expected=$(mktemp -d "$work/expected.XXXXXX")
trap 'rm -f "$expected/index" "$expected/index.lock" && rmdir "$expected"' EXIT
(
  export GIT_INDEX_FILE="$expected/index"
  git -C "$src" read-tree HEAD
  for patch in "${patches[@]}"; do
    git -C "$src" apply --cached "$patch_dir/$patch"
  done
)
if ! GIT_INDEX_FILE="$expected/index" git -C "$src" diff --quiet; then
  if ! git -C "$src" diff --quiet HEAD; then
    echo "Unexpected changes in $src. Choose a clean work directory for this patch set." >&2
    exit 1
  fi
  for patch in "${patches[@]}"; do
    git -C "$src" apply "$patch_dir/$patch"
  done
fi
# CMake globs the native sources. An untracked sync copy such as "kp_flow 2.c"
# can shadow the patched object when the linker reads the static library.
extra_sources=$(GIT_INDEX_FILE="$expected/index" git -C "$src" ls-files --others -- 'native/*.c' 'native/*.cpp')
if [ -n "$extra_sources" ]; then
  printf 'Unexpected native sources in %s. Move them outside the build tree or use a clean work directory:\n%s\n' "$src" "$extra_sources" >&2
  exit 1
fi
(cd "$src" && bash tools/toolchain/fetch.sh)
# Third-party __FILE__ strings are embedded in the public WASM, even in Release.
path_map="-ffile-prefix-map=\"$work\"=."
emcmake cmake -S "$src" -B "$work/build-web" -G Ninja -DCMAKE_BUILD_TYPE=Release -DKP_APP=ON -DKP_CXX_CHECK=OFF '-DKP_WEB_LINK=' \
  "-DCMAKE_C_FLAGS=$path_map" "-DCMAKE_CXX_FLAGS=$path_map"
cmake --build "$work/build-web" --target koprulu --parallel "${JOBS:-4}"
cp "$work/build-web/koprulu.js" "$out/"
gzip -n -9 -c "$work/build-web/koprulu.wasm" > "$out/koprulu.wasm.gz.tmp"
mv "$out/koprulu.wasm.gz.tmp" "$out/koprulu.wasm.gz"
