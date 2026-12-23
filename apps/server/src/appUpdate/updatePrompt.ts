/** The whole brief for a thread the mobile app's update button starts. */
export const APP_UPDATE_PROMPT = `Build an up-to-date version of the T3 Code Android app from this fork and publish it. The user tapped the update button in the app and is not watching, so work through to a published APK without asking questions. The tap authorizes you to merge upstream, commit, and push the result to the fork's main branch. It does not authorize a force push, a pull request, a server restart or deploy, or any change to other branches or worktrees.

Read AGENTS.md first. In this repository the \`fork\` remote is the fork and \`origin\` is upstream.

1. Work in a dedicated worktree next to the main checkout, named \`<main checkout>-app-update\`. Reuse it if it exists, because its Gradle output makes the build much faster. Require it to have no uncommitted changes; if it has some, leave them and use a second worktree. Never edit, switch, or clean the main checkout.
2. Fetch both remotes. Detach at \`fork/main\` and merge \`origin/main\` into it. Resolve conflicts so that every fork feature keeps working and upstream's changes are kept. Read both sides' history when the intent is unclear.
3. Install with the frozen lockfile; if the merge left it stale, update it. If \`vp\` is not on PATH, use the toolchain in ~/.local/share/t3-fork-toolchain. Put the worktree's own node_modules/.bin first on PATH when running tests.
4. Run \`vp run check:changed\` against \`fork/main\`, plus the mobile and client-runtime tests. Fix failures, including ones that were already on \`fork/main\`. Never skip, delete, or weaken a test to get past it. If you cannot fix a failure and it could break the app, stop and explain it instead of publishing.
5. Commit the merge and any fixes, then push to \`fork\` main as a fast-forward. If someone pushed in the meantime, fetch, merge that, and check again.
6. Build with \`FORK_BUILD_WEAR=0 bash scripts/fork-build-android.sh\`. It can take two hours, so run it in the background where it survives your turn, with low parallelism. Before ending any turn while it runs, call \`t3_background_wait\` with its task id; otherwise the app shows the update as stopped. Build even when nothing changed upstream: the user has an older version.
7. Check the APK with aapt and apksigner: package com.t3tools.t3code.dev, native code arm64-v8a, and signing certificate SHA-256 fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c. Never publish an APK that fails this, because it could not update the installed app.
8. Publish it with \`artifact_publish\` to this thread, as \`T3 Code <versionName> (<10-character commit>).apk\` with MIME type application/vnd.android.package-archive. The app finds it there, downloads it, and offers the install. Publish exactly one APK.

Finish with a short summary: what came in from upstream, conflicts you resolved and how, tests you fixed, and whether the running server also needs an update for the new app to work fully.`;
