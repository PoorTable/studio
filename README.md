# Studio

*"Studio" is a working name.*

Studio turns an idea into a tested website, on your own computer. You describe what you want. Studio asks what it needs to know, writes a brief for you to approve, offers three looks on a real page, and builds the site in small parts. Each part has to pass its checks before the next one starts, and you can see the proof.

The AI behind it is yours to choose: Claude, ChatGPT, DeepSeek or a model that runs on your own computer. Studio owns the process, the rules and the checks. The AI only does the single jobs, and Studio never takes its word for anything.

![Studio while it builds a site: the parts on the left, the site itself on the right, the checks below](docs/pictures/building.png)

*The pictures show made-up apps from Studio's demo.*

## What you get

- **A normal project.** Next.js, SQLite, one folder per feature, and a set of shared components. It works without Studio.
- **One design.** Colors, fonts and spacing come from the look you picked. A part that brings its own is refused.
- **Tests and proof.** Every requirement that a machine can test has a test that failed before the feature existed and passes now, with screenshots for phone and desktop. What only a person can judge is listed as such.
- **Limits.** Agents, and the code they write, run in a sandbox. They reach the project and the addresses they need, not your home folder.

## Status

This is a first version. It makes websites, not mobile apps, and it starts new ones. It can't take over an existing project yet.

What has been tried so far, and what hasn't:

| | |
|---|---|
| The whole way from one sentence to a finished site | Tested with a scripted agent, not yet with a cloud model |
| Claude, ChatGPT and DeepSeek | The connection is built and tested with stand-ins. No real run yet |
| A small local model (qwen3:8b on a Mac with 16 GB) | Writes a good brief. Too weak for the later steps |
| macOS | Developed and tested here |
| Linux (Ubuntu) | Tested with every change, without a real agent |
| Windows | Doesn't work |

## Install the app

Studio is an app with a window of its own, for macOS and Linux. It brings its own Node, so you only need Git. There is no download yet, so build it once, with [Node](https://nodejs.org) 24.5 or newer:

```bash
git clone https://github.com/PoorTable/studio.git
```

```bash
cd studio && npm ci && npm run build-app
```

Then open the `.dmg` in `build` and drag Studio into your Applications. On Linux, unpack the `.tar.gz` and start `studio` in it, after reading [docs/linux.md](docs/linux.md).

A copy that you build is signed only for your own computer. On another Mac, macOS refuses to open it at first.

## Install for the command line

For developers and build servers. You need [Node](https://nodejs.org) 24.5 or newer, Git, and macOS or Linux. On Linux, also follow [docs/linux.md](docs/linux.md).

```bash
git clone https://github.com/PoorTable/studio.git
```

```bash
cd studio && npm ci
```

```bash
npx --yes playwright@1.66.1 install chromium-headless-shell
```

The app needs this one too. It gets the browser that runs the checks, about 90 MB.

Then see what is ready on your computer. This calls no model:

```bash
node packages/cli/src/main.ts doctor
```

## Choose a model

Studio works through agents that you install yourself. `doctor` shows the command for each.

| | Agent | Costs | Your project's text goes to |
|---|---|---|---|
| Claude | Claude Code, through `claude-agent-acp` | Your Anthropic API key | Anthropic |
| ChatGPT | Codex, through `codex-acp` | Your OpenAI API key or your plan | OpenAI |
| DeepSeek | OpenCode | Your DeepSeek API key | DeepSeek |
| Local model | OpenCode with Ollama or LM Studio | Nothing | Nobody |

Studio never asks for a key and never saves one. You put it in a variable in the terminal that starts Studio, and Studio passes it only to the agent that needs it. [docs/try-cloud-agents.md](docs/try-cloud-agents.md) goes through it step by step, with a test of what each model is good at.

A local model needs a window of at least 64,000 tokens to build. Smaller ones can still do the questions and the brief, and you can choose a different model for each step.

## Start

Open the app. Closing its window on a Mac leaves Studio working, and quitting stops every job first. From the command line, Studio opens in your browser instead:

```bash
node packages/cli/src/main.ts
```

Your apps lie in `~/Studio`, Studio's own files in `~/.studio`.

You set a limit for cost and time per app. Agents report their cost only after each job, so a job that is running can go over it. The spending limit in your account with the vendor is the one that counts.

To check a finished app without any AI, run this in its folder:

```bash
node /path/to/studio/packages/cli/src/main.ts check
```

## How it works

1. **Questions.** A few, one at a time, each with a suggestion.
2. **Brief.** What gets built, and how each requirement will be tested. You approve it.
3. **Look.** Three directions, each shown on a real page of your app. You pick one.
4. **Plan.** Studio splits the work into parts that each do one thing.
5. **Build.** For each part, one job writes the tests and another the feature. Studio checks the result eight ways: only the right files, clean code, modular, matches the look, small tests, does what you asked, accessible, nothing else moved. What fails goes back with the reason. After three tries, the next model gets a turn, or you're asked.
6. **Lessons.** What went wrong, and what fixed it, is kept in a central store on your computer, and helps with later jobs. You can read, edit and switch off each lesson.

![Three looks for one app](docs/pictures/look.png)

## What leaves your computer

Only what an agent sends to the company whose model you picked: the idea, the brief, the plan and the code of that app. The page always names these companies. With "local only", nothing does. Studio itself has no telemetry and no account. Building downloads the website's packages from npm.

## Read more

- [The design](docs/superpowers/specs/2026-12-28-studio-design.md) and [every decision since](docs/decisions.md)
- [What was proven about the limits](docs/proofs/confined-agents.md)
- [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changes](CHANGELOG.md)

## Licence

[Apache-2.0](LICENSE). The fonts and other work that comes with Studio have [licences of their own](NOTICE). Claude, ChatGPT and DeepSeek belong to their companies, which have nothing to do with this project.
