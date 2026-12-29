# 08 Everything together

**Build** in `packages/cli`: `studio` opens the page with the real engine, blueprint, knowledge and agents; `studio check` runs the checks of the project in this folder without any AI; `doctor` and `signin` stay.

- Ctrl+C stops every job and site and leaves nothing behind.
- `doctor` results decide which models are suggested for which stage. The user can override that.
- A test, only with `STUDIO_SLOW=1`, goes from one sentence to a finished one-page site with the real blueprint, the real checks and a scripted agent that writes real code.

**From the parts, collected while they were built:**

- *Engine:* `openStudio({...})` from `@studio/engine`. Knowledge gets `switches: (id) => studio?.switches(id)`, reports get `writeReports` from `@studio/evidence`. `create(idea, settings?)`. Checks throw only for problems of this computer, since that holds the app. Two Studios on one folder are kept apart by the engine's lock.
- *Page:* `servePage(studio, { port, onNewAddress })`. Each address works once, and `onNewAddress` gets the next one: print it as "if your browser loses its way". Use the same port each time if it's free, because drafts are kept per port. If a Studio is already running for this folder, a second `studio` opens that one's newest address instead of failing. `ModelInfo.notes` comes from the fit test's warnings.
- *Blueprint:* `websiteBlueprint({ home })` has everything but `checks` (ticket 06). Generated projects must not lie below a `node_modules` folder, nor in the temp folders (their previews then use 150 % CPU).
- *Agents:* the engine's `AgentJob` also has `allowPackages`.
- *Browser for the checks:* Playwright's headless shell is a download of about 90 MB. `studio` never downloads anything unasked: `doctor` says that it's missing and how to get it, and so does the page before the first build.
- Text from agents never reaches the terminal with control characters.
- Where things lie: settings and journals in one folder (`~/.studio`, or `STUDIO_HOME`), generated apps where the user can find them (`~/Studio/<app>`). Say so when `studio` starts.
