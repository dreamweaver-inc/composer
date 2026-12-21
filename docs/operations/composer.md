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

### Custom frontend builds on macOS

For a custom frontend, start from a clean checkout of the published branch you trust. Use an HTTPS GitHub origin, Git and npm. The first build installs its own tools.

```sh
bash scripts/composer.sh frontend
```

In **View → Use Custom Frontend…**, select `~/Library/Application Support/Composer Frontends/Current` and choose **Trust and Use**. This gives builds from that branch access to Composer, including conversations and command execution.

The sidebar shows a read-only build label. For example, `v261221.0139-k` means December 21, 2026 at 1:39 AM PT, built by K. Set `COMPOSER_BUILD_ORIGIN` to the builder’s initial or use the local account’s first letter. Hover for the full revision. To refresh from the configured branch, run `bash "$HOME/Library/Application Support/Composer Frontends/Updater/update.sh"`. The updater skips unchanged revisions and stops on a divergent branch or a changed T3 release.

The same folder contains `Previous` for rollback after an update and `Updater/update.log` for diagnostics. If the first build fails after setup, retry with `bash "$HOME/Library/Application Support/Composer Frontends/Updater/update.sh"`. You can return to the bundled frontend from the View menu.

## Moving through threads

When the right panel fits beside the chat, it and Thread details keep their open or closed state across chats and workspaces. The Linear board shows linked teams across connected environments. Files, terminals and browser tabs stay with their own chat.

Use ⌘Enter from the composer, conversation or sidebar to send and open the next unsent draft, then the first unread thread when there are no other drafts. With an empty composer the same shortcut advances without sending anything. A new chat shows zero context until the provider reports usage. When there are no unread threads, repeat it to walk through idle agents. Adjust **Settings → Appearance → Agent flash duration** to change how long the destination appears. Set the slider to zero to turn it off.

In **Settings → Appearance**, turn on **Enable legacy shapes** to use the original sixteen characters. Turn it off to return to your saved characters and style. The context and usage bars start neutral, turn amber as capacity runs low and turn red near the limit. The line on Usage shows even consumption up to the next reset. Running ahead of that line can also trigger a warning.

## Linear board (experimental)

Connect Linear and link your team to a project under **Settings → Source control & issues → Issue trackers**. In the right panel, choose **+ → Linear board**. Use the regular right panel toggle to close or reopen it. Use **Mine** to filter by assignee, search by title or ID, and select a status to jump to its column. Open a card to follow its link to Linear. The board is read-only. Use Linear to edit issues, move them between columns or comment. **Load more** brings in older issues when counts end in a plus. Drag the left edge to resize the panel. Composer remembers that width separately across projects.

## Updating the fork

`composer` is our default branch. `main` is the original fork point. The [release record](../../.composer-upstream) pins a stable T3 tag and its commit. Use [GitHub CLI](https://cli.github.com/) to check for new releases.

```sh
vp run composer status
vp run composer sync
```

Sync fetches the latest stable tag from the original repository, checks its ancestry and stages a merge for review. It runs the checks against that release. If there is a conflict, resolve it, update the release record as printed, stage your changes and run `vp install --frozen-lockfile` followed by `vp run composer verify`. To cancel a pending merge, use `git merge --abort`.

Review the diff, build the Mac app, then commit and push to `origin composer`. The sync command never publishes. Leave upstream deployment workflows disabled on this fork.

[Development guide](00_development.md) · [T3 documentation](https://github.com/pingdotgg/t3code/tree/main/docs)
