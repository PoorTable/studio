# 15 Studio is a standalone app

The user on 29 December 2026: "No freaking browser, standalone app." So Studio has an icon and a window of its own. Nobody needs a browser tab or a terminal to use it. The approved screens stay as they are and move into that window.

**How:** Electron, in a new package `packages/app`, because it gives macOS and Linux the same window from the same code, with the browser engine that the page is tested in. A copy of Node with npm comes inside the app, so users don't install Node.

## The window

- Double-clicking Studio opens the window with the page in it. There is one Studio at a time: opening it again brings the window to the front.
- Studio's engine runs as a process of its own, started with the Node inside the app, and tells the window its one-time address over the process's own channel, never over a file or the command line. Closing the window on macOS leaves Studio working, as Mac apps do. Quitting stops every job first, as Ctrl+C does now, and shows that it's stopping. If the window's process dies, the engine stops by itself. If the engine dies, the window says so and offers to start it again.
- "Open site", reports and screenshots open in windows of Studio, not in a browser. The app's folder opens in Finder or the file manager. A link to another website opens in the user's browser, and only after a click.
- An app started by a double click doesn't get the terminal's `PATH`. Studio still finds Git and agents that the user installed, for example with Homebrew or nvm.
- A menu with the usual entries, so that copy, paste, undo, zoom, close and quit work. Window size and place are remembered.

## Safety

- The page is ordinary web content: `contextIsolation`, `sandbox`, no Node in it, a content policy, no new permissions. It may go only to its own address. Generated sites are untrusted. They get neither the page's cookie nor anything the app offers to the page, no camera, no notifications, no downloads without asking.
- What the app offers to the page is a short list of named calls. Each checks who calls and what is passed.
- Switch off what Electron doesn't need: running as Node through a variable, `NODE_OPTIONS`, `--inspect` (its "fuses").

## Building it

- `npm run build-app` makes `build/Studio.app` and a `.dmg` on macOS, and a folder and `.tar.gz` on Linux. Node is downloaded from nodejs.org with a pinned version and checksum. The parts come from the same compiled files as the npm package.
- `npm run try-app` starts the built app with folders of its own, and checks: the window shows the start page, no address was opened in a browser, a confined job runs with the Node inside the app, quitting ends everything.
- An icon in the style of the page's (`packages/page/browser/icon.svg`).
- Signing needs the user's paid Apple account, so the app is only signed for this computer. The build takes a signing identity as an option for later.

`studio check` and `studio doctor` stay as commands for developers and build servers.
