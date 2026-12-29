# 01 Confined processes side by side

**Why:** the sandbox package holds one set of limits per process, so only one boundary can be open. Studio shows the growing website (generated code, so it must be confined) while an agent works on the next task. That needs two.

**Build** in `packages/boundary`, exported from its index:

```ts
/** Runs a command in limits of its own, next to any other. */
export function runConfined(policy: Policy, command: string[], options?: {
  env?: Record<string, string>
  timeLimitMs?: number
  signal?: AbortSignal
  onOutput?(text: string): void
}): Promise<{ code: number | null; timedOut: boolean; output: string; refusals: Refusal[] }>

/** Starts a server in limits of its own that this computer's browser can open. */
export function serveConfined(policy: Policy, command: (port: number) => string[], options?: {
  env?: Record<string, string>
  signal?: AbortSignal
  /** How long it may take until it answers. */
  readyWithinMs?: number
}): Promise<{ url: string; ended: Promise<string>; stop(): Promise<void>; refusals(): Refusal[] }>
```

- Each call starts a small helper process of ours (`node src/<helper>.ts`) that opens the boundary, runs the command and reports back. The policy goes to it over a pipe or IPC, never as an argument or a file others can read.
- If Studio dies, even by `kill -9`, the helper notices and ends everything it started.
- `output` keeps the last 200,000 characters of both channels together.
- `serveConfined` listens for the browser on `127.0.0.1` only. macOS: the job may listen on the chosen port; keep the reach as narrow as `own-servers.ts` does today, and don't pay its five seconds where a single port is enough. Linux: a job has its own network, so pass connections in through a relay, in the spirit of `src/relay.ts` but in the other direction, through the sandbox's proxy. WebSockets must work, because Next.js uses one in dev mode.
- It's ready when the port answers HTTP at all. If the command ends first or time runs out, reject with an error that holds the last output.

**Tests:** two at once with different limits, neither able to use the other's; a server that is reachable from outside, with a WebSocket or another upgraded connection; output limit; time limit; abort; the helper cleans up after `kill -9` of its parent; a folder with spaces, an apostrophe and brackets; refusals come back. They have to pass on macOS here and on Linux in GitHub's run, so think Linux through carefully: bubblewrap, `/tmp` closed, seccomp without Unix sockets.
