#!/usr/bin/env bash
# Builds Octave Web from a tag into one archive: the built files under site/, the headers to
# send outside /api, and the browser floor resolved from the tag's date. The same tag gives the same bytes.
# Usage: release/build.sh TAG OUT_DIR
set -euo pipefail

# The published digests were made with GNU gzip; another compressor gives different bytes.
if ! gzip --version 2>&1 | grep -q "Free Software Foundation"; then
  echo "release/build.sh needs GNU gzip to reproduce the published digest" >&2
  exit 1
fi

tag="${1:?usage: build.sh TAG OUT_DIR}"
out_dir="${2:?usage: build.sh TAG OUT_DIR}"
repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
# Resolve pnpm from the mise pin, never from PATH: Node 25 and later ship no Corepack.
pnpm_bin="$(mise -C "$repo" which pnpm)"
commit="$(git -C "$repo" rev-parse --verify "$tag^{commit}")"
commit_time="$(git -C "$repo" log -1 --format=%ct "$commit")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Only the tag's committed files are built: nothing from this checkout's working tree.
# Tags up to web-v0.4.2 kept the app in web/ beside shared/; later tags keep it at the root.
if git -C "$repo" cat-file -e "$commit:web/package.json" 2>/dev/null; then
  git -C "$repo" archive "$commit" web shared | tar -x -C "$work"
  app="$work/web"
else
  app="$work/app"
  mkdir -p "$app"
  git -C "$repo" archive "$commit" | tar -x -C "$app"
fi
(
  cd "$app"
  # The archived checkout has no git history; its floor belongs to the tag's commit.
  export SOURCE_DATE_EPOCH="$commit_time"
  # The version About reports: the release build's own, from the commit it was built from.
  export OCTAVE_VERSION="0.0.0-$commit"
  "$pnpm_bin" install --frozen-lockfile
  # A plain build: VITE_SAMPLE_DATA unset leaves out the sample data and test films.
  env -u VITE_SAMPLE_DATA "$pnpm_bin" build
)

site="$app/dist"
# shortcut: one invented title stands for all of src/data/sample.ts; change it if that title is renamed.
if [ -e "$site/films" ] || grep -rqs "Ash and Amber" "$site"; then
  echo "the build holds sample data" >&2
  exit 1
fi

stage="$work/octave-web"
mkdir -p "$stage"
cp -R "$site" "$stage/site"
(
  cd "$app"
  SOURCE_DATE_EPOCH="$commit_time" node tools/emit-browser-floor.mjs "$stage/browsers.json"
)
(
  cd "$app"
  node --input-type=module -e '
    import { contentSecurityPolicy } from "./security-policy.ts";
    process.stdout.write(`Content-Security-Policy: ${contentSecurityPolicy}\nReferrer-Policy: no-referrer\n`);
    // File names under assets/ are hashed, but index.html is not: a browser must ask again each time.
    process.stdout.write("Cache-Control: no-cache\n");
  '
) > "$stage/headers"

mkdir -p "$out_dir"
archive="$out_dir/octave-web-$tag.tar.gz"
tar -C "$work" --sort=name --mtime="@$commit_time" --owner=0 --group=0 --numeric-owner \
  --mode="u+rwX,go+rX,go-w" --format=posix --pax-option=exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime \
  -cf - octave-web | node "$(dirname "$0")/normalize-tar.mjs" | gzip -9 -n > "$archive"
(cd "$out_dir" && sha256sum "$(basename "$archive")" > "$(basename "$archive").sha256")
cat "$archive.sha256"
