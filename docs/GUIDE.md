# gh-ui

A desktop GitHub client in the spirit of GitHub Desktop: local git and GitHub in one simple window, built on GitHub's own Primer design system, with a built-in Claude agent that reviews code, handles CodeRabbit / Greptile comments, fixes failing CI and re-runs Actions.

Everything runs on your computer: GitHub API calls, sign-in, Actions logs, local git, and the agent (with your own Anthropic key). No server involved.

## Run the desktop app

```bash
npm install
npm run electron:dev        # Vite + Electron with hot reload
```

Package it:

```bash
npm run electron:build      # unpacked app in release/ (fast, for testing)
npm run electron:dist       # dmg/zip (mac), nsis (win), AppImage/deb (linux)
```

### Updates

The app checks GitHub for a newer release every 6 hours, without sending any token, and says so in the tab strip. It doesn't update itself, because automatic updates on macOS need an Apple Developer ID. Homebrew installs get the upgrade command copied and Terminal opened; other installs get the release page. Settings → Updates checks on demand, and Settings → Features turns the notice off.

### Releases

Work lands on `main`. Moving `release` up to `main` builds the macOS installers in GitHub Actions and publishes them as a new GitHub Release (`.github/workflows/release.yml`). A pull request from `main` into `release` runs the same build without publishing and shows the version it would release in the run's summary. To add a platform, add a row to the workflow's matrix.

Once that pull request's build passes, fast-forward `release` instead of using the merge button:

```bash
git fetch origin && git push origin origin/main:release
```

GitHub marks the pull request merged, and `release` stays the same commit as `main`, so neither branch is ever ahead of the other. GitHub's merge button can't fast-forward: **Create a merge commit** still works, but leaves `release` one merge commit ahead of `main` each time. A squash, a rebase or a direct commit to `release` fails the run without publishing, because it would give wrong versions; undo it on `release` and release again.

Versions are `vX.Y.Z` git tags, and a published version is never replaced. `scripts/next-version.mjs` bumps the latest tag from the commit messages since it:

| Commits since the last release | Bump | Example |
| --- | --- | --- |
| `feat!:`, any `type!:` or a `BREAKING CHANGE:` footer | major (minor before 1.0) | `1.2.3` → `2.0.0` |
| `feat:` | minor | `1.2.3` → `1.3.0` |
| anything else | patch | `1.2.3` → `1.2.4` |

`package.json`'s version is a floor: set it higher to choose a version yourself, such as `1.0.0`. It isn't updated on each release; the installers get the tag's version at build time.

macOS builds are ad-hoc signed, not notarized (no Apple Developer ID, see electron-builder docs). The Homebrew cask in [PlaygrndLabs/homebrew-tap](https://github.com/PlaygrndLabs/homebrew-tap) clears macOS's quarantine flag on install, and each release pins it to its version and installer checksums; that needs a `HOMEBREW_TAP_TOKEN` repository secret that can write to the tap. For a direct download, see the README. Smoke test a build: `GH_UI_SMOKE_TEST=1 release/mac-arm64/gh-ui.app/Contents/MacOS/gh-ui`.

## Sign in

| Method | Desktop | Notes |
| --- | --- | --- |
| Personal access token (classic or fine-grained) | ✓ | Classic: `repo, workflow, read:org, project, notifications` (`read:project` is enough to view projects; `delete_repo` only to delete repositories). Fine-grained: Contents, Pull requests, Issues, Actions, Checks, Projects, plus Administration, Webhooks, Secrets and Variables for repository settings (+ Workflows to edit `.github/workflows`). Fine-grained tokens can't read notifications. |
| GitHub CLI session (`gh auth token`) | ✓ | Reuses your existing `gh auth login`. |
| OAuth device flow | ✓ | Needs the client ID of an OAuth App or GitHub App with “Enable Device Flow”. Set it on the login screen or in Settings → OAuth app. A GitHub App's client ID gives a `ghu_` user token, which works except for notifications. |
| GitHub Enterprise Server / GHE.com | ✓ | “Change host” on the login screen. |
| GitHub App installation token (`ghs_`) | — | Not accepted: it has no user. Use the app's client ID with the device flow instead. |

Multiple accounts are supported (avatar panel → Add account / switch). Signing in again with the same login on the same host replaces that account's saved token. On desktop, tokens are encrypted with the OS keychain (Electron `safeStorage`); in the browser they live in `localStorage` for that origin. When GitHub starts rejecting a saved token (revoked, or an expired `ghu_` token), a banner offers **Sign in again**; gh-ui can't refresh tokens itself because GitHub's refresh grant needs the client secret.

### Creating an OAuth App for sign-in

At github.com → Settings → Developer settings → OAuth Apps → New OAuth App (or, for an app owned by an organization you administer, `https://github.com/organizations/<org>/settings/applications/new`):

| Field | Value |
| --- | --- |
| Application name | Anything (`gh-ui`); it's what the “Authorize” screen shows. |
| Homepage URL | Any URL, e.g. your GitHub profile. |
| Redirect URI | Web OAuth only: `https://<your-domain>/api/oauth/callback` (locally `http://127.0.0.1:8799/api/oauth/callback`). Leave wildcard matching off. |
| Enable Device Flow | On. |
| Expire user access tokens | **Off.** gh-ui doesn't refresh tokens: refreshing needs the client secret, which a desktop app can't keep. With expiry on, you'd sign in again every 8 hours. |

gh-ui's own OAuth App is built in through `.env` (`VITE_GITHUB_CLIENT_ID`) and used on github.com, so users don't enter a client ID there; other hosts ask for their own. A client ID is public and can be shared. If you fork gh-ui, replace it with your own. Anyone can authorize an OAuth App, but each person only gets a token for their own account.

## What's in it

The app is built for repositories, pull requests and Actions. Home is a work queue: pull requests waiting on you, your own, and failing or running Actions. A pull request shows its checks, reviews and conflicts on one line, with Re-run failed, copy link and Check out, which uses your local clone. Discussions, Projects, Wiki, Security and quality, Insights, repository settings, the Home activity feed and a few smaller parts start switched off; turn them on in Settings → Features.

- **Repository tabs** — one Chrome-style tab per repository, each with its own view and Claude chat. A link to another repository moves to its tab, and pages outside a repository (search, profiles, settings) get their own. An item clicked in an organization's or a person's project opens in its repository's tab as well, so the project's tab stays on the list, with its view, filter and scroll. **+** opens the repository list: folders on your Mac, repositories on GitHub, Add local folder, Clone, New. Right-click a tab for the system menu: Copy link, Open in browser, Pin tab, Open to the side, Close split view, Close tab. A pinned tab stays at the start of the strip with a pin instead of a close button, ⌘W and middle-click leave it open, and it's remembered with the other tabs.
- **Tabs** — a repository's tab has the server's icon (GitHub, GitLab, this Mac, or a plain server) and reads `repo - branch`. When two open tabs would look the same, they add the owner (`acme/coopr`) or, for two clones, the folder above them (`coopr (work)`). The branch is shortened first when space runs out, and hovering shows the full address.
- **Repository and Branch menus** — the desktop app's menu bar has GitHub Desktop's actions for the focused tab: Push (Cmd+P), Pull (Cmd+Shift+P), Fetch (Cmd+Alt+T), Show in Finder (Cmd+Shift+F), Open in Terminal (Ctrl+`), New Branch (Cmd+Shift+N), Rename (Cmd+Shift+R), Delete (Cmd+Shift+D), Stash All (Cmd+Shift+S), Discard All (Cmd+Shift+Backspace), Create Pull Request (Cmd+R) and more. Update from main (Cmd+Shift+U) fetches and merges the default branch into the current one; Merge (Cmd+Shift+M), Squash and Merge (Cmd+Shift+H) and Rebase (Cmd+Shift+E) ask which branch. When conflicts stop a merge or rebase, a bar under the toolbar shows how many are left and offers to finish or abort.
- **Toolbar** — Each menu's icon sits on a color of its own (Location blue, Worktree amber, Branch green, the sync button purple, the page's picker pink), so you can find one without reading its label. Location says where the repository lives: GitHub, On this Mac and GitLab (or whichever server its remote is on), or Only on this Mac. A repository only on GitHub offers Clone repository there, and a folder only on this Mac offers Publish repository beside a gear for Repository settings. For any other folder, clicking it opens those settings: add, change or remove remotes, and set this repository's commit name and email. A folder with any remote is never offered Publish, and Pull requests and Actions only appear for repositories on GitHub. The branch menu is the only place to choose a branch, and picking one opens the Branch tab. It lists the current branch (the default one for a repository not cloned yet) and then the rest by their latest commit, newest first, counting a branch as new as the newer of its copy on this Mac and the one on the remote; right-click a branch to rename it, copy its name, check it out in a new worktree or delete it. One sync button becomes Publish branch, Pull, Push or Fetch as the repository needs. The pull request picker is on every page, followed by a picker for the open tab's runs, issues or releases. Below it, every page is a tab of its own: Branch, Pull requests, Actions, Code, Issues, Releases, and Discussions, Projects, Wiki, Security, Insights and Repository settings when they're on. Each tab keeps its page while another is shown, as it was left: the open pull request, its scroll, what was typed. Clicking the tab you're on leaves the page alone. At the end of the row: Refresh (reloads what the page shows), plus Open in editor and Show in Finder for folders. Copy link and Open in browser for the page on show are in the window tab's right-click menu (pages don't repeat them, except a pull request, which has a copy link button beside its title); on the Branch tab, the picked commit has its own. A tab's count is its open pull requests or issues, or the branch's changed files.
- **Panes** — every list and detail can be resized by dragging or with the arrow keys, and hidden by dragging its divider well past the edge (or pressing Enter on it); drag or click the strip that's left to bring it back. Double-click a divider to reset it. Layouts are remembered, and shared by all tabs.
- **Inbox** — reviews you were asked for and your pull requests with failing checks, across all repositories.
- **Split view** — two tabs side by side: drag a tab to an edge, or use its menu (Open to the side, Close split view), or ⌘\\.
- **Comment and description editor** — GitHub's formatting toolbar and shortcuts (Cmd-B, Cmd-I, Cmd-E, Cmd-K, Cmd-Shift-. for a quote, Cmd-Shift-7, 8 and L for lists), lists that continue on Enter, and pasting a URL over selected text to link it.
- **Mermaid diagrams** — drawn in the app, in its light or dark theme, wherever Markdown appears.
- **Code** — file tree, README, About/languages/releases, branch & tag picker, go-to-file, syntax-highlighted file view with line links, in-place edit & commit, commits and commit diffs, branches (ahead/behind, PR links, create/delete).
- **Pull requests** — picked from the toolbar's menu (Open, To review, Mine, Assigned, Closed, All; the checked-out branch's pull request first; the search box asks GitHub, so it finds any pull request by words or number and takes qualifiers such as `author:octocat label:bug is:merged`), and shown at the window's full width: chat next to its files or commits, per-commit diffs, and under the title a merge-readiness summary as on github.com's new overview page: whether it can merge, its checks, reviews, open threads and files viewed, each blocker with its fix (update branch, re-run failed, ready for review) and the merge button (merge/squash/rebase, delete branch after). Ready for review, Close and Reopen sit in the header beside Check out. In a tab that has the repository's folder, Check out is one click: it switches that folder to the pull request's branch the way the Branch menu does (fetching it first if only GitHub has it, offering to stash changes that are in the way, and pulling a branch that was already here), then reads Checked out. A branch that another worktree holds gets Open worktree instead, and the arrow beside the button has the other clones and the `gh pr checkout` command. Search and filter all, and New pull request, at the foot of the menu; conversation timeline filtered to All, Unresolved or Mine, oldest or newest first, with review threads (reply, resolve/unresolve, edit, delete), reviewers/assignees/labels editing, Commits, Checks (annotations, re-run), Files changed (file tree, unified/split diff, line authors, “viewed” tracking, approve / request changes; images and SVGs shown before and after, and Markdown rendered, with a switch back to the diff), compare & create PR (New pull request starts from the recently updated branches, each with Compare & pull request or its open pull request). An open pull request keeps itself up to date: the app asks GitHub about it every 20 seconds (every minute once it's closed), and a push, comment, review or label from anywhere else shows up without Refresh; settled checks are asked about again every minute.
- **Code review** — select lines by dragging a line's “+” or shift-clicking line numbers (one side, one hunk) for multi-line comments; “Add a suggestion” (⌘G) in the comment editor; **Commit suggestion** / **Add suggestion to batch** on suggested changes (from reviewers, CodeRabbit or Greptile) when you can push, refused if the branch moved, with Co-authored-by credit. A pending review started anywhere (github.com, `gh`, another client) is picked up over GraphQL: new comments and replies go into it, its comments can be edited or deleted, and **Finish your review** submits or abandons it.
- **Issues** — list, and in the desktop app a toolbar menu (Open, Closed) to jump between them; create, comment, close as completed / not planned, labels & assignees.
- **Actions** — runs picked from the toolbar's menu (All, Failing, This branch) and shown at full width; all workflows with filters at the foot of the menu, run summary and job graph, step-by-step logs with search and collapsible groups, re-run all / failed / single job, cancel, delete, `workflow_dispatch` with inputs, artifacts.
- **Notifications** — inbox with reasons and repository filters, mark read / done / unsubscribe.
- **Releases** — release notes, assets and download counts, per-tag pages, picked from a toolbar menu in the desktop app; with push access, draft/edit/delete releases (choose or create a tag, generate release notes, pre-release / latest, discussion) and attach or remove assets (desktop only: GitHub's upload host sends no CORS headers).
- **Discussions** — categories, upvotes, answered state, threaded comments and replies.
- **Projects** — Projects (v2) linked to the repo, and an organization's or user's own projects from the Projects tab of their profile. Your projects in the account menu lists yours and then each of your organizations', and the menu lists your organizations themselves, including any GitHub's own list leaves out for this sign-in but that own a repository you can reach or have open in the app (github.com's `/orgs/<org>/projects/<n>` and `/users/<user>/projects/<n>` links open in-app). Each saved view is a tab with its own layout (table or board; a roadmap shows as a table), filter, visible columns, sorting and grouping. The filter bar takes GitHub's project filters (`assignee:octocat is:open`) and GitHub applies them; a changed filter or layout stays unsaved until you Save it to the view or Discard it. Add, rename and delete views from the tabs. Drag cards between columns, edit single-select, text, number, date and iteration cells, add draft issues or existing issues/PRs, and move, archive, delete or convert items (editing needs the `project` scope, or Projects read and write on a fine-grained token). Assignees, labels, linked pull requests, reviewers, milestone and repository columns are shown but edited on the issue or pull request. A repository's Projects tab lists only the projects linked to it and links to all of its owner's. When GitHub won't show projects, the page says why and what to do for the way you signed in: the `gh auth refresh -s project` command for a GitHub CLI session, the token's settings for a personal access token, signing in again for OAuth, and what to ask for when an organization limits apps or wants single sign-on.
- **Security and quality** — Dependabot, code scanning, secret scanning alerts and repository advisories.
- **Insights** — weekly pulse, 52-week commit activity, top contributors.
- **Repository settings** (admins) — General (rename, features, merge buttons, default branch, Danger Zone with typed confirmations), About details, Collaborators and invitations, classic branch protection rules, rulesets (read-only), Webhooks with recent deliveries and redeliver, Deploy keys, Actions secrets (encrypted in the app with the repository's public key) and variables.
- **Wiki** — the desktop app clones `<repo>.wiki.git` and renders its pages (GitHub has no wiki API).
- **Branch** — the branch chosen in the toolbar, which checks it out in a folder and just shows it for a repository not cloned yet: tabs for uncommitted files with staging, the branch's history and its checks, with the selected file or commit beside them. The branch's open pull request is named beside the branch's name and opens with a click; a branch on GitHub without one has Create pull request there instead (not the default branch, which pull requests merge into). History lists every commit as in GitHub Desktop: the subject, then author and time, with an arrow on ones not pushed or not pulled yet. Anyone a commit's Co-authored-by lines name is shown beside the author, picture and name, and the picked commit's description sits under its title without those lines. Not pushed, above the list, narrows it to the commits only on your Mac; a folder with no remote has nothing to push to, so it shows neither. A commit shows its changed files beside all of their diffs, with changed images shown before and after rather than as a binary file; picking a file scrolls to its diff, and the file in view stays marked. Commit (with agent-written messages), undo, discard, and stash when a switch would overwrite changes. As in GitHub Desktop, a stash stays with the branch it was made on: on that branch, Stashed Changes at the bottom of Changes shows its files and diffs, with Restore to bring them back and Discard to drop it. Works for a folder with no GitHub repository (with a Publish prompt) and for a repository not cloned yet. Clone with HTTPS uses your signed-in token; SSH URLs use your SSH keys, and the clone dialog offers to switch them to HTTPS.

### Keyboard shortcuts (desktop)

| Shortcut | Action |
| --- | --- |
| ⌘T | New tab, which offers repositories to open |
| ⌘W | Close tab (not a pinned one); closing the last one leaves a new tab. ⌘⇧W closes the window. |
| ⌘⇧T | Reopen the last closed tab |
| ⌥-click a link | Open it in the other pane, starting split view if needed |
| ⌘\\ | Split view on or off |
| ⌘⌥\\ | Move focus to the other pane |
| ⌘1…⌘8, ⌘9 | Go to that tab; ⌘9 is the last one |
| ⌃Tab, ⌃⇧Tab | Next, previous tab |
| ⌘[, ⌘] | Back, forward in the active tab |
| ⌥⌘1…⌥⌘5 | Home, Pull requests, Issues, Notifications, Local repositories (in the active tab) |
| ⌘⇧A | Toggle the agent |

On Windows and Linux, use Ctrl for ⌘.

## The agent

Open it with the **Agent** button (or ⌘⇧A in the desktop app). Until an API key is saved in Settings → Agent (or a proxy is set up on the web), the agent's buttons don't show anywhere. It knows what page you're on and offers page-specific actions: *Review this PR*, *Address bot comments*, *Fix failing checks*, *Explain failure*, and more. Bot comments get an **Address** button that hands that one comment to the agent.

It works through GitHub tools: reading PRs, diffs, files, review threads, checks, runs and job logs, discussions, releases and security alerts; and — after your approval — replying to and resolving review threads, posting comments, reviews and discussion replies, adding multi-line review comments and suggestions, committing fixes (multi-file commits with exact string edits, guarded by the expected head SHA), re-running / cancelling / dispatching workflows, updating and merging PRs.

- **Approval**: read tools run automatically; every write shows an Approve / Deny card unless you turn on auto-approve in Settings → Agent.
- **Models**: Claude Opus 5.5 by default (Sonnet 5.5, Haiku 5.5, Fable 5.1 selectable), adaptive thinking, configurable effort, streaming with eager tool-input streaming, prompt caching, and server-side refusal fallback enabled on models that support it.
- **Key**: your Anthropic API key, stored encrypted; requests go straight to api.anthropic.com.

## Security model (desktop)

- The UI is served from a custom `app://gh-ui` origin with a CSP. Nothing navigates that document or opens another window: links outside the app go to your browser, and in-app links become validated paths in a tab's own router.
- Rendered markdown comes from GitHub's own HTML and is sanitized again with DOMPurify.
- Mermaid diagrams are written by whoever wrote the pull request, so they render in a sandboxed frame with no origin and no network access, and only the sanitized SVG reaches the app. Pointing at a diagram shows a button that opens it in a dialog over the page, fitted to it and no bigger than the diagram needs; from there the buttons, `+`, `-` and `0`, a pinch or Ctrl-scroll zoom it, dragging moves it, and Esc or a click outside the dialog closes it.
- The renderer can only run allow-listed git subcommands inside repositories you added, and never with options that execute programs, write arbitrary files or force-overwrite (`electron/git-policy.cjs`, tested in `electron/git-policy.test.ts`). Your token is given to git only for HTTPS fetch/pull/push/clone to the signed-in host, through an environment-scoped credential helper.
- Main-process HTTP (device flow, logs) is limited to public HTTPS hosts and drops the token on redirects.

## Development

```bash
npm run typecheck
npm test                    # vitest: agent loop (mocked API), device flow, PAT verification, git policy, suggestions, sealed box, projects GraphQL, parsers, links, tab state
npm run test:e2e:desktop    # real Electron app, throwaway profile: local git flow, gh sign-in, one tab per repository, branches, pull requests, Actions, panes, inbox, wiki clone + render
npm run build               # typecheck + production bundle
```

Layout: `src/` React app (`pages/`, `components/`, `lib/` incl. `lib/agent/`), `pages/workspace/` the desktop views, `electron/` main + preload.

## Packaging for Windows and Linux

`npm run electron:dist` is set up for NSIS (Windows) and AppImage + deb (Linux). From an Apple Silicon Mac the Windows app and the Linux AppImage/deb were built. The Linux arm64 app was launched in an Ubuntu 24.04 container under Xvfb and passed the smoke test (`GH_UI_SMOKE_TEST=1 ./gh-ui --no-sandbox`); the Windows app hasn't been launched. Two things need you:

- The `.deb` needs a maintainer: add `author` (`name`, `email`) to `package.json`, or `build.linux.maintainer`.
- electron-builder's default NSIS and AppImage tools are x86_64 only: install Rosetta 2 or build on Windows/Linux CI. Without `xz`/`gtar` on macOS, the deb also needs `-c.deb.compression=gz`.

## Not covered yet

The editor can't attach files, because GitHub has no public API for comment uploads, and it doesn't autocomplete @mentions or #references yet.

Not checked against real accounts: project editing (mocked data only); the line authors column on a pull request (checked with a folder's `git blame`, not signed in). Logged-in screens follow GitHub's docs and weren't compared side by side with github.com. Mixed-side comment ranges (from a deleted line to an added line); editing rulesets, environment and organization secrets, and settings pages without an API (Pages, Actions permissions, social preview, …); saved views, filters and organization/user projects (mocked data only); multi-select fields, editing labels/assignees, and the item side panel in Projects; signed/notarized builds. The Windows package builds but hasn't been launched. Actions logs are split into steps from GitHub's second-precision step times (the API no longer exposes per-step logs), so a composite action's last inner step can occasionally show at the top of the next step.
