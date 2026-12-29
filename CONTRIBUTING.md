# Contributing

```bash
npm ci
```

```bash
npm run typecheck
```

```bash
npm test
```

The tests take one to two minutes and need no AI account and no key. On Linux, follow [docs/linux.md](docs/linux.md) first. Three slow ones build a real website and run it in a browser. They need the internet and about 5 minutes:

```bash
STUDIO_SLOW=1 npm test
```

To see the page with made-up apps:

```bash
node packages/page/demo/main.ts
```

## How it's built

Node runs the TypeScript as it is, so there is no build step. Each package does one job:

| Package | Job |
|---|---|
| `boundary` | Runs programs in the sandbox. The only one that knows the sandbox package |
| `agents` | Starts agents and talks to them. The only one that knows Claude, ChatGPT and the others |
| `project` | The files of an app, their formats, and what counts as proven |
| `engine` | The steps from the idea to the finished app |
| `blueprint-website` | What a website is: starter, looks and checks. The only one that knows Next.js |
| `evidence` | The reports about what was proven |
| `knowledge` | The lessons |
| `page` | What you see in the window |
| `cli` | The `studio` command, which puts everything together |
| `app` | The window, and Studio's engine as a process of its own. The only one that knows Electron |

The [rules for every change](docs/tickets/README.md#rules-for-every-ticket) are short. Three matter most:

- **Everything from an agent or a generated project is untrusted:** text, file names, links, output, pictures. Studio itself runs without limits, so it never runs or follows any of it.
- **Studio says "done" only for what a check has shown.**
- **Write the test first**, and see it fail.

Write down decisions in [docs/decisions.md](docs/decisions.md), with the reason.

## The npm package

Node doesn't run TypeScript inside `node_modules`, so the published package holds JavaScript. This builds it, installs it into an empty folder and tries it there:

```bash
npm run try-package
```

## The app

This builds `build/Studio.app` and a `.dmg` on macOS, or a folder and a `.tar.gz` on Linux. It downloads Electron from GitHub and Node from nodejs.org, and checks both:

```bash
npm run build-app
```

This builds it without the file to pass on, and tries it in the background with folders of its own. It starts no real agent and opens nothing in your browser:

```bash
npm run try-app
```

`npm test` needs neither Electron nor a screen. `node scripts/try-app.ts --built --pictures FOLDER` takes the app that is there already, and keeps pictures of its windows.

The window runs `main.ts` in Electron. The engine runs `engine.ts` in the Node inside the app, because Electron can't stand in for Node any more: that is one of the things `build-app` switches off. The two only exchange the messages in `channel.ts`.
