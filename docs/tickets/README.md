# Tickets for the first version

Design: [`docs/superpowers/specs/2026-12-28-studio-design.md`](../superpowers/specs/2026-12-28-studio-design.md). It decides wherever a ticket is silent. Interfaces: `packages/project/src`. Decisions: [`docs/decisions.md`](../decisions.md).

| Ticket | Package | Needs |
|---|---|---|
| [01 Confined processes side by side](01-side-by-side.md) | `boundary` | – |
| [02 Website blueprint](02-blueprint.md) | `blueprint-website` | – |
| [03 Engine](03-engine.md) | `engine` | – |
| [04 Shared knowledge](04-knowledge.md) | `knowledge` | – |
| [05 The page](05-page.md) | `page` | – |
| [06 Checks in the browser, inside the limits](06-checks.md) | `blueprint-website` | 01, 02 |
| [07 Evidence reports](07-evidence.md) | `evidence` | – |
| [08 Everything together](08-together.md) | `cli` | 01–07 |
| [09 The badly behaved agent](09-bad-agent.md) | `cli` tests | 08 |
| [10 Ready to publish](10-publish.md) | root | 08 |
| [11 Ready for cloud agents](11-cloud-test.md) | `docs`, `cli` | 08 |
| [12 What the first real model showed](12-first-trials.md) | `engine`, `page`, `cli` | 08 |
| [13 The user's work and computer stay safe](13-your-work-is-safe.md) | `engine`, `cli` | 12 |
| [15 Studio is a standalone app](15-standalone-app.md) | `app` | 08 |
| [16 Setting up without a terminal](16-no-terminal.md) | `app`, `page`, `cli` | 14, 15 |
| [17 Checks that hold](17-checks-that-hold.md) | `blueprint-website` | 12 |
| [14 No dead ends, and "done" stays true](14-no-dead-ends.md) | `engine`, `page` | 12 |

## Rules for every ticket

- Node `>=24.5` runs the TypeScript directly: no enums, no parameter properties, no build step. Relative imports end in `.ts`. Type check with `npm run typecheck`.
- Tests use `node:test` in `packages/<name>/test/*.test.ts`. Write a test, watch it fail, then make it pass. No test needs an AI account, a key or, unless the ticket says so, the internet.
- Helpers exist: `packages/boundary/test/helpers.ts` (`tempFolder`, `listen`, `setEnv`, `assertStopped`) and `packages/agents/test/fixture.ts` with a scripted fake agent. Use them.
- Only add a dependency that the ticket names, with an exact version. Only `packages/boundary` imports the sandbox package.
- Every package is private, Apache-2.0, `"type": "module"`, `"exports": "./src/index.ts"`, and has one job. The engine never names an agent, a model or a website framework.
- Everything an agent or a generated project produces is untrusted: text, file names, links, output. Never run it outside the boundary, never follow a link it left, never let it draw on the terminal or the page.
- Studio never asks for, prints or stores a key, never publishes, deploys or pushes, and says "done" only for what a check has shown.
- Code reads like the existing packages: short files with one job, plain names, comments only for what the code can't say, and messages in plain words that say what to do.
- Stay inside your packages. If an interface in `packages/project` is wrong for the job, make the smallest change that works and name it in your report.
- Stop only processes you started. No global installs. Leave nothing running and nothing in the temp folder.
