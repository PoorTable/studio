# Security

## Report a problem

Please don't open a public issue. Use "Report a vulnerability" on the repository's Security tab on GitHub. Say what you did, what happened, and on which system.

Most serious are ways for an agent or a generated website to get out of its limits, to reach a key or a private file, or to make Studio say that something passed when it didn't.

## What Studio protects

Studio treats everything from an agent or a generated project as untrusted. Those run in a sandbox (Seatbelt on macOS, bubblewrap on Linux, through `@anthropic-ai/sandbox-runtime`):

- They write only to a working copy of the app, a home folder of their own and a temporary folder.
- They can't read your home folder, other volumes or shared temporary folders.
- They reach only the addresses of the model you picked. A local model is reached through a gate that lets nothing but chats with that model through.
- When a job ends or is stopped, Studio ends everything it started.

`studio doctor <model> --escape` has a real agent try to break these limits, and looks at the result from outside. If the sandbox can't start, Studio doesn't run anything.

## Studio's window

The app shows Studio's page as ordinary web content: in Chromium's sandbox, without Node, and only at Studio's own address. It offers the page two calls, which show an app's folder and open its report. Each checks who calls, and works only after a click.

A generated website gets a window and cookies of its own, no camera, no notifications and nothing from Studio. A link to another website opens in your browser, and only after a click. The window that shows reports runs no scripts.

## What it doesn't protect

- **What you send to a model.** A cloud model gets the idea, brief, plan and code of the app it works on. Don't put secrets there.
- **A key you pass on.** The agent that uses it can read it, and it can reach the company it belongs to. Make a key only for Studio and set a spending limit.
- **Files outside the private folders.** Agents can read system files and programs, such as those in `/usr` and `/etc`.
- **A generated website you run yourself.** Outside Studio, it runs with your rights, like any project from the internet. Read the code before you put it online.
- **On macOS, the local network.** A generated site could open itself to it while its preview runs. Studio checks this only when the preview starts.
- **The browser for the checks.** It runs without a sandbox of its own, so Studio's limits are the only wall around it.
- **On Ubuntu,** the sandbox needs a change to the system's rules. [docs/linux.md](docs/linux.md) says what that opens.

The full list is in the [decisions](docs/decisions.md) (13, 20, 45, 50, 62 and 67), and what was tried is in the [proofs](docs/proofs/confined-agents.md).

## Known weakness in a dependency

`npm audit` reports two high entries. Both are [one weakness in zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), in the old version that `@anthropic-ai/sandbox-runtime` uses: checking a huge list can use up the memory. Studio gives that package only settings that it wrote itself, never anything from an agent, so we don't see a way to use it here. It goes away once that package updates.
