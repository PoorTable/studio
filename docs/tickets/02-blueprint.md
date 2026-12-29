# 02 Website blueprint

**Why:** agents assemble screens from tested parts instead of inventing them. This is what keeps every project modular and in one style.

**Build** `packages/blueprint-website`, which implements `Blueprint` from `packages/project/src/parts.ts` except `checks` (ticket 06 adds it) and `serve` (write it against the signatures in ticket 01; until that is joined, keep it behind one small function).

**The starter project** lives in `packages/blueprint-website/starter/`, as real files with a real `package-lock.json`:

- Next.js 16.5.3 (App Router), React 19.3.1, TypeScript, strict. Data in a local SQLite file through `node:sqlite` in `data/`, not in Git. One small helper opens it, turns on foreign keys and runs migrations in order. Server Actions for changes.
- `src/ui/`: accessible, unstyled-by-default components that take every color, font, size and space from variables generated from `studio/design/tokens.json`. Buttons, links, text fields with label and error, text area, checkbox, select, form with a summary of errors, card, list, table, dialog, tabs, navigation header with a phone menu, footer, page layout, hero, empty state, status message, avatar, badge. Plain CSS modules. One public file, `src/ui/index.ts`.
- `src/features/<name>/index.ts` is the only public file of a feature. `src/app/` only assembles.
- `studio/design/tokens.json` in the Design Tokens format, version 2025.10, and a script that turns it into `src/ui/tokens.css`. Light and dark aren't both needed; one theme.
- Fonts: 8 to 12 good, freely licensed families that differ clearly, as `@fontsource`(`-variable`) packages or files in the starter with their licences. They work offline. No request to Google.
- Checks that live in the project and work without Studio: `npm run check:code` (types, ESLint, circular dependencies), `check:modules` (a feature reaches another only through its `index.ts`, only if `studio/architecture.yaml` allows it; `ui` uses no feature), `check:design` (no colors, fonts or sizes outside the tokens in CSS, inline styles or props; no copies of shared components such as a raw `<button>` outside `src/ui`; no new shared component that `studio/plan.yaml` doesn't list), `check:unit` (`node --test` or Vitest, whichever is simpler with TSX), `check:acceptance` (Playwright, 390 and 1280 px wide), `check:accessibility` (axe, WCAG 2.1 AA), `check:appearance` (Playwright screenshots). `npm run check` runs all. Each prints one line for each problem: file, line, what's wrong, what to do instead. Agents read these lines, so make them good.
- `AGENTS.md` with the rules, for agents used outside Studio, and a `README.md` for people: run, test, build.
- Security headers, no telemetry (`NEXT_TELEMETRY_DISABLED`), no outside requests at run time.

**The rest of `Blueprint`:**

- `lookProblems` checks `TEXT_PAIRS` for a contrast of 4.5 to 1, `focus` for 3 to 1 against `background`, and the font names. Each message names the colors and the ratio.
- `applyLook` writes tokens, CSS and `studio/design/brand.md` (name, voice, a simple text logo as SVG with its rules).
- `addLookPages` renders `Look.screen` with the real components, once for each direction, each with its own tokens, on pages such as `/studio-look/1`.
- `create` copies the starter without `node_modules`, `.next` or `data`, also when Studio is installed from npm (npm leaves `.gitignore` out of packages, so store it under another name).
- `install` runs `npm ci --ignore-scripts` with the registry as the only host. Use a cache folder of Studio's own. Say which file an install script is really needed for, if any is.
- `guides`: 15 to 25 short ones for exactly these versions: Server Actions, forms with errors, `node:sqlite`, dynamic routes, metadata, `revalidatePath`, Playwright locators by role, what changed in Next.js 16 that models get wrong, and so on. Check each against the official documentation of that version, and name the source.

**Tests:** quick ones for tokens, contrast, look, create and each rule of the design and module checks, with a good and a bad example each. One slow test, skipped unless `STUDIO_SLOW=1`, creates a project, installs it, and runs `next build` and every check. Run it yourself before you report. Downloads from npm and Playwright's own browser (`npx playwright install chromium-headless-shell`) are fine for this ticket.

**It has to look good.** Open the look pages at both widths with at least three very different directions and judge them: spacing, hierarchy, type, states, nothing overlapping. Generic is a fault.
