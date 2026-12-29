# 06 Checks in the browser, inside the limits

**Why:** Studio never relies on the agent's word. Section 7 of the design.

**Build** `checks` for the website blueprint, `Checks` in `packages/project/src/parts.ts`, on top of the project's own `npm run check:*` (ticket 02) and `runConfined` (ticket 01).

- **Scope** is Studio's own and runs first, outside the project: which files changed since `base`, against the task's module, `files`, `packages` and `components`. Approved files (`studio/`, `src/ui/`, `AGENTS.md`, configuration, lock file) and tests of earlier tasks can't change. Links, submodules and files that change how Git or the tools behave are refused.
- **All other checks** run generated code, so they run confined, on the copy that no agent can reach, with no host open and only their own server. Take the check scripts and configuration from the blueprint, not from the copy, so a project can't weaken its own checks.
- **The browser** also runs inside the limits, because tests that an agent wrote drive it. Prove early that Playwright's headless shell starts there on macOS. Its own sandbox can't work inside ours, so say what that means for safety. On Linux, find out what the closed Unix sockets mean for it. If it can't run there without opening more, stop and report what is needed.
- **Don't trust output.** The results come from a process that ran an agent's code. Decide by what is hard to fake: Studio's own reporter, exit codes, the list of tests read from the files beforehand. A test that prints "passed" or ends the process early is a failure. Skipped, focused (`.only`) and empty tests are failures. Write down what a test could still fake.
- **Criteria.** Each acceptance test names its criterion (`R1.1: …`). Screenshots at 390 and 1280 px and one recording for each requirement, with small files. `confirmFailing` as described in `parts.ts`.
- **Appearance** compares with the accepted screenshots of `finished` tasks. A planned change to the same page isn't a failure.
- `failures` are for the agent: exact, short, at most 30, with file and line.

**Tests:** a good small feature passes everything; one bad example for each check; the tricks above. Slow ones only with `STUDIO_SLOW=1`; run them before you report.

**Already found out** (29 December): Playwright 1.66.1's headless shell runs inside the limits on macOS with `ownServers`, the new `browser` option of `Policy` and `chromiumSandbox: false`. The browsers' folder (`~/Library/Caches/ms-playwright`) has to be in `readable` and in `PLAYWRIGHT_BROWSERS_PATH`. Six tests took one second, and starting took five, because of `ownServers`. A fixed port that the check knows beforehand would avoid that.

**From ticket 02** (the project's own checks): on an empty site all seven take 21 s together, acceptance 9 to 12 s and accessibility 9 s of it. A copy must not lie below a `node_modules` folder, because Node runs no TypeScript there. It needs its own `.git` folder, or Next can stop with EPERM on one further up. The browser checks use port 3210, which `PORT` changes. They haven't run inside the limits yet.

**From the review of ticket 07:** the result needs a named test for each criterion and a screenshot at 390 and 1280 px for each requirement, or `proofOfRequirement` in `packages/project` won't count it. Failures are never listed for a check that passed.
