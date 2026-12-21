#!/usr/bin/env bash
# Manual builds and upstream merges. Nothing here pushes a branch or starts the app.
set -euo pipefail
cd "$(dirname "$0")/.."
upstream=https://github.com/pingdotgg/t3code.git
read -r base revision < .composer-upstream

fail() { printf '%s\n' "$*" >&2; exit 1; }
require_clean() {
  [[ $(git branch --show-current) == composer ]] || fail "Switch to the composer branch first."
  [[ -z $(git status --porcelain) ]] || fail "Save your changes before updating."
  git merge-base --is-ancestor "$revision" HEAD || fail "The recorded T3 release is missing from this checkout. Fetch the full history."
}
latest() {
  local tag
  tag=$(gh api repos/pingdotgg/t3code/releases/latest --jq '.tag_name')
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Unexpected T3 release name."
  printf '%s\n' "$tag"
}
has_speech_sdk() {
  local sdk
  sdk=$(xcrun --sdk macosx --show-sdk-version 2>/dev/null) || return 1
  [[ ${sdk%%.*} =~ ^[0-9]+$ && ${sdk%%.*} -ge 26 ]]
}
build_mac() {
  [[ $(uname -s) == Darwin ]] || fail "Build the Mac app on macOS."
  # An older standalone Command Line Tools SDK may be selected alongside a newer Xcode.
  if ! has_speech_sdk; then
    if [[ -z ${DEVELOPER_DIR:-} && -d /Applications/Xcode.app/Contents/Developer ]]; then
      export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
    fi
    has_speech_sdk || fail "Composer's speech helper needs the macOS 26 SDK or newer. Install Xcode 26 or newer and select it with DEVELOPER_DIR."
  fi
  local arch
  case $(uname -m) in
    arm64) arch=arm64 ;;
    x86_64) arch=x64 ;;
    *) fail "Unsupported Mac architecture." ;;
  esac
  vp run dist:desktop:artifact --platform mac --target dir --arch "$arch" \
    --build-version "${base#v}" --output-dir "$PWD/release/composer"
}
install_mac() (
  local candidates=(release/composer/mac*/Composer.app)
  [[ ${#candidates[@]} == 1 && -d "${candidates[0]}" ]] || fail "Expected one Mac build under release/composer."
  local app="${candidates[0]}"
  local dest=/Applications/Composer.app
  local id=inc.dreamweaver.composer
  [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist") == "$id" ]] || fail "This is not a Composer build."
  [[ ! -L "$dest" ]] || fail "The install location is a symbolic link."
  if [[ -e "$dest" ]]; then
    [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$dest/Contents/Info.plist") == "$id" ]] || fail "Another app is already using that name."
    if pgrep -f '^/Applications/Composer\.app/Contents/MacOS/Composer( |$)' >/dev/null; then
      fail "Quit Composer before installing the new build."
    fi
  fi
  local stage backup
  stage=$(mktemp -d /Applications/.composer-install.XXXXXX)
  trap 'rm -rf "$stage"' EXIT
  ditto "$app" "$stage/Composer.app"
  codesign --verify --deep --strict "$stage/Composer.app"
  if [[ -e "$dest" ]]; then
    backup=$(mktemp -d "$PWD/release/previous.XXXXXX")
    mv "$dest" "$backup/Composer.app"
    printf 'Previous version saved in %s\n' "$backup"
  fi
  if ! mv "$stage/Composer.app" "$dest"; then
    if [[ -n ${backup:-} && ! -e "$dest" ]]; then mv "$backup/Composer.app" "$dest"; fi
    fail "Could not install Composer."
  fi
  printf 'Installed %s\n' "$dest"
)
sync_upstream() {
  require_clean
  local target commit
  target=$(latest)
  if [[ "$base" == "$target" ]]; then
    printf 'Already on T3 %s.\n' "$target"
    return
  fi
  git fetch --no-tags "$upstream" "refs/tags/$target:refs/tags/$target"
  commit=$(git rev-parse "refs/tags/$target^{commit}")
  git merge-base --is-ancestor "$revision" "$commit" || fail "Upstream history diverged. Review the tag before merging."
  if ! git merge --no-ff --no-commit "$commit"; then
    printf 'Resolve the merge, update .composer-upstream to "%s %s" and run vp run composer verify.\n' "$target" "$commit" >&2
    fail "Use git merge --abort to cancel."
  fi
  printf '%s %s\n' "$target" "$commit" > .composer-upstream
  git add .composer-upstream
  vp install --frozen-lockfile
  vp run check:changed "$commit"
  printf 'T3 %s is staged. Review and commit the merge.\n' "$target"
}
case "${1:-status}" in
  status) printf 'Composer uses T3 %s.\n' "$base"; tag=$(latest); printf 'Latest stable T3 is %s.\n' "$tag" ;;
  sync) sync_upstream ;;
  verify) vp run check:changed "$revision" ;;
  build) build_mac ;;
  install) build_mac; install_mac ;;
  frontend) exec /bin/bash scripts/composer-frontend.sh setup ;;
  update)
    require_clean
    git fetch --no-tags origin refs/heads/composer
    git merge --ff-only FETCH_HEAD
    vp install --frozen-lockfile
    exec bash scripts/composer.sh install
    ;;
  *) fail "Use vp run composer status, sync, verify, build, install, frontend or update." ;;
esac
