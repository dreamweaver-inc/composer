#!/usr/bin/env bash
# Bootstrap the installed updater before the checkout has dependencies.
set -euo pipefail
umask 077
root="$HOME/Library/Application Support/Composer Frontends"
updater="$root/Updater"
current="$root/Current"
previous="$root/Previous"
export GIT_TERMINAL_PROMPT=0
unset VITE_HTTP_URL VITE_WS_URL

fail() { printf '%s\n' "$*" >&2; exit 1; }
status() { printf 'composer-build:%s\n' "$1"; }

# Pin the source at setup. No path, branch, URL or shell fragment comes from a thread.
setup() {
  local branch remote commit
  branch=$(git symbolic-ref --short HEAD)
  remote=$(git remote get-url origin)
  commit=$(git rev-parse HEAD)
  [[ "$remote" =~ ^https://github\.com/[A-Za-z0-9_.-]+/composer(\.git)?$ ]] ||
    fail "Use the HTTPS origin of a trusted Composer fork."
  [[ -z $(git status --porcelain) ]] || fail "Save your changes before setting up the updater."
  [[ ! -e "$updater" && ! -e "$current" && ! -e "$previous" ]] ||
    fail "A managed build already exists. Run the installed Updater/update.sh script."
  mkdir -p "$root"
  stage=$(mktemp -d "$root/.setup.XXXXXXXX")
  trap 'rm -rf "$stage"' EXIT
  git clone --quiet --no-checkout --depth=1 --single-branch --branch "$branch" "$remote" "$stage/repo"
  [[ $(git -C "$stage/repo" rev-parse HEAD) == "$commit" ]] ||
    fail "The published branch must match this checkout."
  cp .composer-upstream "$stage/base"
  cp scripts/composer-frontend.sh "$stage/update.sh"
  npm install --prefix "$stage/tools" --no-save --no-audit --no-fund --prefer-offline \
    node@26.14.0 pnpm@12.26.0 vite-plus@1.9.0
  mv "$stage" "$updater"
  trap - EXIT
}

finish() {
  # The terminal can close as soon as it receives the final status.
  if [[ -n "$stage" ]]; then rm -rf "$stage"; fi
  rm -f "$updater/lock"
  status "$outcome" >&3
}

update() {
  cd "$updater"
  export PATH="$updater/tools/node_modules/.bin:$PATH"
  # An interrupted build may have left its lock behind.
  if [[ -L lock ]] && ! kill -0 "$(readlink lock)" 2>/dev/null; then rm -f lock; fi
  if ! ln -s "$$" lock 2>/dev/null; then
    status busy
    exit 1
  fi
  stage=
  outcome=failed
  exec 3>&1
  trap finish EXIT
  exec >update.log 2>&1
  status checking >&3
  local target active base revision
  if [[ "$1" != first ]]; then git -C repo fetch --quiet --no-tags origin; fi
  target=$(git -C repo rev-parse --verify '@{upstream}^{commit}')
  if [[ -e "$current" ]]; then
    active=$(cat "$current/revision")
    [[ "$active" =~ ^[0-9a-f]{40}$ ]] && git -C repo merge-base --is-ancestor "$active" "$target" ||
      { outcome=diverged; exit 1; }
    if [[ "$active" == "$target" && -s "$current/index.html" ]]; then
      outcome=current
      return
    fi
  fi
  git -C repo show "$target:.composer-upstream" | cmp -s base - ||
    { outcome=incompatible; exit 1; }
  read -r base revision < base
  status building >&3
  stage=$(mktemp -d "$updater/.build.XXXXXXXX")
  git -C repo archive "$target" | tar -x -C "$stage"
  (
    cd "$stage"
    vp install --frozen-lockfile --filter @t3tools/web... --filter @t3tools/monorepo
    cd apps/web
    APP_VERSION="${base#v}" T3CODE_WEB_SOURCEMAP=0 VITE_COMPOSER_BUILD="$target" vp build
    node - <<'VERIFY'
const fs = require("node:fs");
const html = fs.readFileSync("dist/index.html", "utf8");
const entries = Array.from(html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g), m => m[1]);
if (!entries.some(file => file.endsWith(".js"))) throw Error("Missing frontend entry");
for (const file of entries) fs.accessSync("dist" + file);
const manifest = JSON.parse(fs.readFileSync("dist/.vite/manifest.json", "utf8"));
// Vite can retain unused worker records. Follow the actual entry point graph.
const seen = new Set(["index.html"]);
for (const key of seen) {
  const item = manifest[key];
  for (const file of [item.file, ...(item.css ?? []), ...(item.assets ?? [])]) {
    fs.accessSync("dist/" + file);
  }
  for (const next of [...(item.imports ?? []), ...(item.dynamicImports ?? [])]) seen.add(next);
}
VERIFY
  )
  printf '%s\n' "$target" > "$stage/apps/web/dist/revision"
  status applying >&3
  if [[ -d "$current" ]]; then
    if [[ -e "$previous" ]]; then
      [[ -f "$previous/revision" ]] || fail "Unexpected backup directory."
      mv "$previous" "$stage/old"
    fi
    mv "$current" "$previous"
  fi
  if ! mv "$stage/apps/web/dist" "$current"; then
    if [[ -d "$previous" ]]; then mv "$previous" "$current"; fi
    exit 1
  fi
  outcome=updated
}

if [[ "${1:-}" == setup ]]; then
  setup
  exec /bin/bash "$updater/update.sh" first
fi
update "${1:-}"
