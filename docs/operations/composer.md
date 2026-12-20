# Composer for Mac

Install [Vite+](https://viteplus.dev/guide/) and [Xcode 26 or newer](https://developer.apple.com/xcode/). Open Xcode once to finish setup. The speech helper needs the macOS 26 SDK or newer. The build looks for Xcode in Applications if your command line tools are older.

```sh
git clone https://github.com/dreamweaver-inc/composer.git
cd composer
vp install --frozen-lockfile
vp run composer install
```

The last command builds for this Mac, verifies the app and puts it in Applications. It keeps the previous Composer in `release/previous.*`. To make a copy under `release/composer` without installing it, use `vp run composer build`.

**Quit T3 Code before opening Composer.** The two apps use the same local profile and server home. A newer server can upgrade the database. Back up your profile before switching. macOS may ask for Keychain access.

The local app works without a Dreamweaver account. For T3 Connect, supply the public client settings in [the environment example](../../.env.example) in your own `.env` before building. Keep that file out of Git.

## Updates

Quit Composer. In a clean checkout on the `composer` branch, run

```sh
vp run composer update
```

This fast-forwards to the latest published Composer commit, installs the locked dependencies and replaces the local app. It stops if your branch has diverged. A local build uses this command for updates. Signed release builds use the Composer release feed on GitHub.

## Updating the fork

`composer` is our default branch. `main` is the original fork point. The [release record](../../.composer-upstream) pins a stable T3 tag and its commit. Use [GitHub CLI](https://cli.github.com/) to check for new releases.

```sh
vp run composer status
vp run composer sync
```

Sync fetches the latest stable tag from the original repository, checks its ancestry and stages a merge for review. It runs the checks against that release. If there is a conflict, resolve it, update the release record as printed, stage your changes and run `vp install --frozen-lockfile` followed by `vp run composer verify`. To cancel a pending merge, use `git merge --abort`.

Review the diff, build the Mac app, then commit and push to `origin composer`. The sync command never publishes. Leave upstream deployment workflows disabled on this fork.

[Development guide](00_development.md) · [T3 documentation](https://github.com/pingdotgg/t3code/tree/main/docs)
