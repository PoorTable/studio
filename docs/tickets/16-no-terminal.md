# 16 Setting up without a terminal

Follows ticket 15. A user who has never opened a terminal can get from the first start to a finished website.

- **Keys.** The Models page takes a key in a password field. It goes from the page to the app's own process, never through Studio's web address, and is kept encrypted with the system's keychain (Electron's `safeStorage`). If the system offers no safe place, the key is kept only until Studio quits, and the page says so. A key is never shown again, only "Saved" with buttons to replace and remove it. It's given only to the agent of that model. It never reaches a log, a journal, a report or another agent. Variables from a terminal keep working for developers.
- **Agents.** The Models page has "Install" for each agent. It names the package, the vendor and the size, and installs the pinned version into Studio's own folder with the npm inside the app, never globally. One the user already has is used instead.
- **The browser for the checks** gets an "Install" as well, with its size.
- **Trying a model.** The fit test and the escape test can be started on the Models page. Before it starts, the page says what is sent, to whom, and that it may cost money.
- **Signing in with a ChatGPT plan** opens the vendor's page in the user's own browser. That is the one place where a browser is needed, because vendors want it that way.
- **Git.** If it's missing, Studio says how to get it on this system.
- A first start shows these as three short steps. Nothing is downloaded or sent before a click.
