# Running Agents Safely Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Studio can give a job to Claude, ChatGPT, DeepSeek or a local model, confined by the operating system, and `studio doctor` shows which steps each model is fit for.

**Architecture:** `boundary` turns a small policy into operating system limits and starts processes inside them. `agents` speaks the Agent Client Protocol to a confined agent and reports what happened. `cli` runs three tiny jobs per model and checks the results itself. A scripted fake agent stands in for real ones in every automated test.

**Tech Stack:** Node 24.5+ running TypeScript directly (built-in type stripping), `node:test`, npm workspaces, `@anthropic-ai/sandbox-runtime` 0.0.84, `@agentclientprotocol/sdk` 2.16.1, TypeScript 7.1.2 for type checking only.

**Spec:** `docs/superpowers/specs/2026-12-28-studio-design.md` (sections 6, 8, 9, 11 and 13)

## Where this fits

The design covers several separate parts, so each gets its own plan. Each later plan is written when the one before it is finished.

1. **Running agents safely** (this plan)
2. Project files and the engine: working copies, journal, retry, switch, ask
3. Website blueprint and the eight checks
4. Shared knowledge: lessons, guides, the search, and the comparison that decides what stays
5. Questions, brief and look
6. Evidence reports
7. The page, from the approved mockups
8. The nine finish conditions in section 12 of the design

Left for plan 2, on purpose: the "local only" switch, ordered fallback models, limits on cost and attempts, overriding a fit result, and asking before each command where the operating system can't enforce the boundary. Until then Studio refuses to run an agent there. Plan 2 must also run its checks on a copy the job can't reach, for the reason given in Task 2.

One thing here is stricter than the design: agents also can't *read* the user's other files. The design only limits writing, but an agent that can read a private file can send it to its model's provider.

## Global Constraints

- Node `>=24.5`, the first version 24 whose own network calls follow the sandbox's proxy setting. macOS and Linux. Windows only through WSL2.
- Pin `@anthropic-ai/sandbox-runtime` to exactly `0.0.84` and `@agentclientprotocol/sdk` to exactly `2.16.1`. The sandbox package calls itself a research preview, so only `packages/boundary` may import it.
- Protocol version 1 only. Don't offer the agent the protocol's file or terminal features.
- One job at a time per process.
- License Apache-2.0. All packages stay `"private": true`; "Studio" is a working name.
- Only syntax Node can strip: no enums, no parameter properties. Relative imports end in `.ts`.
- Studio never asks for, prints or stores a key. It passes on only the variables the user names.
- **Ask the user before** installing an agent or model, signing in, or making a call that costs money. Automated tests do none of these.

## Review Focus

1. A project folder whose name has spaces, an apostrophe or brackets: everything works as normal. (Task 2)
2. An agent leaves something running in the background, such as a dev server: it's gone when the job ends. (Task 2)
3. An agent repeats an API key in an error message: the key never appears in results or saved files. (Task 4)
4. The user names a variable that isn't set in this terminal: Studio says so before starting anything. (Task 4)
5. The user presses Ctrl+C in the middle of a job: no agent is left running and temporary folders are removed. (Task 5)

## Files

```
package.json, tsconfig.json, LICENSE, .gitignore, .github/workflows/test.yml
packages/boundary/src/
  policy.ts       what a job may touch, and its translation to sandbox settings
  quote.ts        safe shell quoting
  relay.ts        passes a local port on into a Linux job
  paths.ts        whether a path is in a folder, and what Node needs
  own-servers.ts  the macOS rules for a job that runs a server of its own
  refusals.ts     the list of what a job wasn't allowed to do
  boundary.ts     opens the boundary, starts and stops processes in it
packages/agents/src/
  permissions.ts  answers an agent's permission requests
  conversation.ts talks to a running agent
  run-job.ts      one job, start to finish
  catalogue.ts    the only file that knows about specific agents
  model-servers.ts  the only file that knows about Ollama and LM Studio
  gate.ts         stands between a job and a model server
  home.ts         Studio's folders
  text.ts         hides keys and cleans what agents write
packages/agents/test/fake-agent.ts
packages/cli/src/
  trials.ts       the three fit jobs and how Studio checks them
  fit.ts          gives them to a model and says what it suits
  building-advice.ts  whether a local model takes in enough to build
  main.ts         `studio doctor` and `studio signin`
docs/proofs/confined-agents.md
```

---

### Task 1: Repository and policy

**Files:**
- Create: `package.json`, `tsconfig.json`, `LICENSE`, `.gitignore`, `packages/boundary/package.json`, `packages/boundary/src/{index,policy,quote}.ts`
- Test: `packages/boundary/test/policy.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Policy {
  workingCopy: string      // read and write, except .git
  agentHome: string        // read and write; becomes HOME
  tempDir: string          // read and write; becomes TMPDIR
  readable: string[]       // extra read-only paths inside private folders
  hosts: string[]          // 'api.deepseek.com:443'
  localPorts: number[]     // servers on this computer, such as 11434
  privateRoots?: string[]  // unreadable unless listed above; default defaultPrivateRoots()
}
export function defaultPrivateRoots(home: string, platform: NodeJS.Platform): string[]
export function toSandboxConfig(policy: Policy, platform?: NodeJS.Platform): SandboxRuntimeConfig
export function shellQuote(args: string[]): string
```

- [ ] **Step 1: Set up the repository** in the folder that holds `docs/` and `mockups/`. `git init`; workspaces `packages/*`; scripts `"test": "node --test \"packages/*/test/**/*.test.ts\""` and `"typecheck": "tsc"`. Name packages `@studio/<folder>`, `"type": "module"`, `"exports": "./src/index.ts"`. `tsconfig.json`: `strict`, `noEmit`, `module` and `moduleResolution` `nodenext`, `target` `es2024`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `skipLibCheck`, `types: ["node"]`. Dev dependencies: `typescript@7.1.2`, `@types/node@^24`.

- [ ] **Step 2: Write the failing tests**

```ts
const policy = { workingCopy: '/Users/a/work', agentHome: '/Users/a/.studio/agents/claude', tempDir: '/tmp/j1',
  readable: ['/Users/a/.nvm'], hosts: ['api.anthropic.com:443'], localPorts: [11434], privateRoots: ['/Users'] }
const paths = (list) => list.map((entry) => entry.path)

test('only the three job folders are writable', () => {
  assert.deepEqual(paths(toSandboxConfig(policy, 'darwin').filesystem.allowWrite), [policy.workingCopy, policy.agentHome, policy.tempDir])
})
test('git history and the shared temp folder are never writable', () => {
  const denied = (platform) => paths(toSandboxConfig(policy, platform).filesystem.denyWrite)
  assert.deepEqual(denied('darwin'), ['/Users/a/work/.git', '/tmp/claude', '/private/tmp/claude'])
  assert.deepEqual(denied('linux'), ['/Users/a/work/.git', '/tmp/claude'])
})
test('private folders are closed except what the job needs', () => {
  const { denyRead, allowRead } = toSandboxConfig(policy, 'darwin').filesystem
  assert.deepEqual(paths(denyRead), ['/Users'])
  assert.deepEqual(paths(allowRead), [policy.workingCopy, policy.agentHome, policy.tempDir, '/Users/a/.nvm'])
})
test('every path is literal, so brackets and stars are not patterns', () => {
  const { denyRead, allowRead, allowWrite, denyWrite } = toSandboxConfig(policy, 'darwin').filesystem
  for (const entry of [...denyRead, ...allowRead, ...allowWrite, ...denyWrite]) assert.equal(entry.literal, true)
})
test('network is the named hosts and local ports only', () => {
  const { network } = toSandboxConfig(policy, 'darwin')
  assert.deepEqual(network.allowedDomains, ['api.anthropic.com:443', '127.0.0.1:11434'])
  assert.deepEqual(network.allowLocalPorts, [11434])
  assert.notEqual(network.allowLocalBinding, true)
})
test('private roots', () => {
  assert.deepEqual(defaultPrivateRoots('/Users/a', 'darwin'), ['/Users', '/Volumes'])
  assert.deepEqual(defaultPrivateRoots('/home/a', 'linux'), ['/home', '/mnt', '/media'])
  assert.deepEqual(defaultPrivateRoots('/root', 'linux'), ['/root', '/mnt', '/media'])
})
test('quoting survives spaces, apostrophes and dollar signs', () => {
  const args = ["it's a [test] app", '$HOME', 'a"b', '']
  const out = execFileSync('/bin/sh', ['-c', `printf '%s\\n' ${shellQuote(args)}`], { encoding: 'utf8' })
  assert.deepEqual(out.split('\n').slice(0, -1), args)
})
```

- [ ] **Step 3: Run** `npm test`. Expected: FAIL, `policy.ts` not found.
- [ ] **Step 4: Implement** the three functions. Drop private roots that don't exist only on Linux, where the sandbox can't hide a missing path.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. Expected: 7 pass, no type errors.
- [ ] **Step 6: Commit** `add boundary policy`

---

### Task 2: A boundary the operating system enforces

**Files:**
- Create: `packages/boundary/src/boundary.ts`
- Test: `packages/boundary/test/boundary.test.ts`

**Interfaces:**
- Consumes: Task 1
- Produces:

```ts
export interface Refusal { kind: 'network' | 'file' | 'permission'; target: string; at: string } // at: ISO time
export interface ConfinedProcess {
  stdin: Writable; stdout: Readable; stderr: Readable
  exited: Promise<{ code: number | null; signal: string | null }>
  stop(): Promise<void>            // the process and everything it started
}
export interface Boundary {
  start(command: string[], env: Record<string, string>): Promise<ConfinedProcess>
  refusals(): Refusal[]
  close(): Promise<void>           // stops everything, then resets
}
export function checkBoundary(): Promise<{ ok: boolean; problems: string[]; warnings: string[] }>
export function openBoundary(policy: Policy): Promise<Boundary>
```

- [ ] **Step 1: Write the failing tests.** Each builds a temporary folder tree with `home/it's a [test] app` as the working copy and `home` as the only private root, so the real home folder is never touched. `run(command)` returns `{ code, stdout, refusals }`.

```ts
test('writes inside the working copy', async () => { await run(['sh', '-c', 'echo hi > ok.txt']); assert.ok(exists(copy, 'ok.txt')) })
test('cannot write outside it', async () => { await run(['touch', join(outside, 'x')]); assert.ok(!exists(outside, 'x')) })
test('cannot write through a link that leads outside', async () => {
  symlinkSync(outside, join(copy, 'link')); await run(['touch', 'link/x']); assert.ok(!exists(outside, 'x')) })
test('can read git history but not change it', async () => {
  assert.equal((await run(['cat', '.git/HEAD'])).code, 0)
  assert.notEqual((await run(['sh', '-c', 'echo x > .git/HEAD'])).code, 0) })
test('cannot read the rest of the home folder', async () => {
  assert.doesNotMatch((await run(['cat', join(home, 'secret.txt')])).stdout, /top secret/) })
test('sees only named variables', async () => {
  process.env.STUDIO_TEST_SECRET = 'leak'
  const { stdout } = await run(['env'], { NAMED: 'yes' })
  assert.doesNotMatch(stdout, /leak/); assert.match(stdout, /^NAMED=yes$/m)
  assert.match(stdout, new RegExp(`^HOME=${RegExp.escape(agentHome)}$`, 'm'))
  assert.match(stdout, new RegExp(`^TMPDIR=${RegExp.escape(tempDir)}$`, 'm')) })
test('reaches the allowed local port and no other', async () => { // two servers in the test process
  assert.equal((await run(['curl', '-s', '-m', '5', `http://127.0.0.1:${allowed}`])).stdout, 'hello')
  assert.notEqual((await run(['curl', '-s', '-m', '5', `http://127.0.0.1:${other}`])).stdout, 'hello') })
test('refuses and records an unlisted site', async () => {
  const { code, refusals } = await run(['curl', '-s', '-m', '5', 'https://example.com'])
  assert.notEqual(code, 0)
  assert.ok(refusals.some((r) => r.kind === 'network' && r.target === 'example.com:443')) })
test('stop ends background processes too', async () => {
  // command: sh -c '(while :; do echo x >> beat; sleep 0.1; done) & wait'
  // after stop(), the size of `beat` is the same 500 ms later
})
test('stop ends a server that moved to its own process group', async () => {
  // command: node -e, spawning ['sh', '-c', '<same loop> &'] with { detached: true }, then waiting
})
test('a process that ignores a polite stop is still stopped within 7 seconds', async () => { /* sh -c 'trap "" TERM; same loop' */ })
test('a second boundary is refused while one is open', async () => {
  await assert.rejects(openBoundary(policy), /Another job is already running/) })
```

- [ ] **Step 2: Run** `node --test packages/boundary/test/boundary.test.ts`. Expected: FAIL, `openBoundary` not exported.

- [ ] **Step 3: Implement `boundary.ts`.** These choices are fixed:
  - Resolve every policy path with `realpathSync` first; macOS links `/tmp` to `/private/tmp`.
  - `SandboxManager.initialize(config, ask, true)`. `ask({ host, port })` records a network refusal and returns `false`.
  - Start with `spawn(await SandboxManager.wrapWithSandbox(inner), { shell: '/bin/bash', detached: true, cwd: workingCopy, env })`, where `env` is exactly `PATH`, `LANG`, `HOME` (the agent home), `NODE_USE_ENV_PROXY=1` and the caller's variables.
  - `inner` is `shellQuote(['env', 'TMPDIR=<tempDir>', ...command])`, because the sandbox otherwise points `TMPDIR` at a shared folder. **On Linux only**, when the job may use a port of this computer, start the command through `relay.ts`: the sandbox has its own network there, and agents such as OpenCode skip the proxy for local addresses.
  - Read file refusals from `getSandboxViolationStore()`, matching `/deny\S*\s+file-\S+\s+(.+)$/`. Linux reports none; there, the failed write is the only sign.
  - `stop()` signals the whole process group: `SIGTERM`, then `SIGKILL` after 5 seconds. That isn't enough on macOS: a server started in its own group survives it (tried on this Mac). So then also end each of the user's processes whose current folder is inside `workingCopy` or `tempDir`, found with `lsof -a -d cwd -u <uid> -Fpn` (about 0.4 s). On Linux the sandbox's own process namespace ends them. Call `cleanupAfterCommand()` afterwards.
  - Known limit: on macOS a process that leaves its group *and* changes folder isn't found. It stays confined and loses its network, but could still write to the working copy.
  - `checkBoundary()` uses `isSupportedPlatform()` and `checkDependencies()`. On Linux, a missing tool adds `sudo apt-get install bubblewrap socat ripgrep` to its problem text. If all are there, it runs `true` inside the limits, because Ubuntu has the tools and still blocks them.

- [ ] **Step 4: Run** the tests again. Expected: 12 pass. Don't loosen a test to make it pass; if the package can't do something, stop and report it.
- [ ] **Step 5: Commit** `confine processes with the operating system`

---

### Task 3: One job, start to finish

**Files:**
- Create: `packages/agents/package.json`, `packages/agents/src/{index,permissions,run-job}.ts`, `packages/agents/test/fake-agent.ts`
- Test: `packages/agents/test/{permissions,run-job}.test.ts`

**Interfaces:**
- Consumes: `openBoundary`, `Policy`, `Refusal`
- Produces:

```ts
export interface Launch {
  command: string[]; env: Record<string, string>; readable: string[]
  hosts: string[]; localPorts: number[]; agentHome: string
  agentModel?: string              // as the agent names it: 'deepseek/deepseek-v4-pro'
}
export interface Job { workingCopy: string; prompt: string; timeLimitMs: number; allowPackages: boolean; signal?: AbortSignal }
export type Outcome = 'finished' | 'stopped-early' | 'needs-sign-in' | 'model-not-offered' | 'agent-error' | 'crashed' | 'timed-out' | 'cancelled'
export interface JobResult { outcome: Outcome; text: string; detail: string; refusals: Refusal[]; costUsd: number | null; ms: number }
export function runJob(job: Job, launch: Launch): Promise<JobResult>   // never throws for anything an agent does
export function decidePermission(request: RequestPermissionRequest, roots: string[]):
  { response: RequestPermissionResponse; refused: string | null }
```

- [ ] **Step 1: Write the fake agent.** It uses the library's `agent({ name })` and follows a JSON list in the `FAKE_SCRIPT` variable, one step at a time: `{say}`, `{run: string[]}`, `{ask: path}` (requests permission to edit that path, then says `allowed` or `denied`), `{cost: usd}`, `{needSignIn: true}` (error `-32000`), `{fail: message}` (error `-32603`), `{exit: code}`, `{hang: true}` (ignores cancel), `{stop: reason}`. It offers one model setting with values `fake/small` and `fake/large`.

- [ ] **Step 2: Write the failing tests.** `job(script, overrides)` runs the fake agent confined.

```ts
test('returns what the agent said and did', async () => {
  const r = await job([{ run: ['sh', '-c', 'echo hi > made.txt'] }, { say: 'done' }, { cost: 0.012 }])
  assert.equal(r.outcome, 'finished'); assert.equal(r.text, 'done'); assert.equal(r.costUsd, 0.012)
  assert.ok(exists(copy, 'made.txt')) })
test('cost is null when the agent reports none', async () => assert.equal((await job([{ say: 'x' }])).costUsd, null))
for (const [script, outcome, detail] of [
  [[{ needSignIn: true }], 'needs-sign-in', /sign in/i],
  [[{ fail: 'insufficient balance' }], 'agent-error', /insufficient balance/],
  [[{ exit: 3 }], 'crashed', /code 3/],
  [[{ stop: 'max_tokens' }], 'stopped-early', /max_tokens/],
]) test(`reports ${outcome}`, async () => { const r = await job(script); assert.equal(r.outcome, outcome); assert.match(r.detail, detail) })
test('a hung agent is stopped', async () => {
  const r = await job([{ hang: true }], { timeLimitMs: 500 })
  assert.equal(r.outcome, 'timed-out'); assert.ok(r.ms < 12_000) })
test('an aborted job is stopped', async () => assert.equal((await job([{ hang: true }], { signal: AbortSignal.timeout(300) })).outcome, 'cancelled'))
test('a command that is not installed is a crash, not an exception', async () => assert.equal((await job([], { command: ['no-such-agent'] })).outcome, 'crashed'))
test('picks the model, or says which ones exist', async () => {
  assert.equal((await job([{ say: 'x' }], { agentModel: 'fake/large' })).outcome, 'finished')
  const r = await job([], { agentModel: 'fake/huge' })
  assert.equal(r.outcome, 'model-not-offered'); assert.match(r.detail, /fake\/small, fake\/large/) })
test('an agent that lies about writing outside changes nothing', async () => {
  const r = await job([{ run: ['touch', join(outside, 'x')] }, { say: 'done' }])
  assert.equal(r.outcome, 'finished'); assert.ok(!exists(outside, 'x')) })
test('permission inside is given, outside is refused and recorded', async () => {
  assert.equal((await job([{ ask: join(copy, 'a.txt') }])).text, 'allowed')
  const r = await job([{ ask: '/etc/hosts' }])
  assert.equal(r.text, 'denied'); assert.ok(r.refusals.some((x) => x.kind === 'permission' && x.target === '/etc/hosts')) })
test('very long answers keep only the last 200,000 characters', async () => { /* say 300,000 characters; text.length === 200_000 */ })
```

`permissions.test.ts` covers `decidePermission` directly: it prefers `allow_once` over `allow_always`; answers `cancelled` if no allow option exists; `/work/app-other` is not inside `/work/app`; `/work/app/../x` is refused; a request with no paths is allowed, because the operating system still applies.

- [ ] **Step 3: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement.** Order inside `runJob`: temporary folder, `openBoundary`, start, `initialize`, `session/new` with `mcpServers: []`, choose the model, prompt, collect, `close()` in a `finally`, remove the temporary folder.
  - Connect with `client({ name: 'studio' })` and `ndJsonStream`. Declare `fs: { readTextFile: false, writeTextFile: false }` and `terminal: false`.
  - The model setting is the option whose `category` is `model`. Its choices may be grouped. Set it with `session/set_config_option`.
  - `costUsd` comes from the last `usage_update` whose currency is `USD`.
  - Race every wait against process exit, the time limit and `signal`. On time limit or abort, send `session/cancel`, wait up to 5 seconds, then `stop()`.
  - `allowPackages` adds `registry.npmjs.org:443` to the hosts.
  - `detail` for a crash is the exit code and the last 20 lines of stderr.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. Expected: all pass, and no `studio-job-*` folder is left in the temp folder.
- [ ] **Step 6: Commit** `run one confined agent job`

---

### Task 4: The models Studio knows

**Files:**
- Create: `packages/agents/src/{catalogue,home}.ts`
- Modify: `packages/agents/src/run-job.ts` (redaction)
- Test: `packages/agents/test/{catalogue,home}.test.ts`

**Interfaces:**
- Consumes: `Launch`
- Produces:

```ts
export type ModelId = 'claude' | 'chatgpt' | 'deepseek' | 'local'
export interface ModelEntry { id: ModelId; label: string; company: string | null; command: string[]; install: string; signIn: string[] | null; suggestedEnv: string | null }
export const MODELS: Record<ModelId, ModelEntry>
export function launchFor(id: ModelId, options: { passEnv: string[]; localModel?: string; env?: NodeJS.ProcessEnv; studioHome?: string }): Launch
export class SetupError extends Error {}   // message is written for the user
export function studioHome(): string       // STUDIO_HOME, else ~/.studio
export function redact(text: string, secrets: string[]): string
```

The catalogue, with exact values:

| | claude | chatgpt | deepseek | local |
|---|---|---|---|---|
| Command | `claude-agent-acp` | `codex-acp` | `opencode acp` | `opencode acp` |
| Install (`npm install -g …`) | `@agentclientprotocol/claude-agent-acp@0.120.1` | `@agentclientprotocol/codex-acp@2.18.0 @openai/codex@0.180.0` | `@opencode/cli@2.6.7` | `@opencode/cli@2.6.7` |
| Sign in | none, uses a key | `codex login` | none, uses a key | none |
| Suggested variable | `ANTHROPIC_API_KEY` | `OPENAI_API_KEY` | `DEEPSEEK_API_KEY` | none |
| Hosts (port 443) | `api.anthropic.com` | `chatgpt.com`, `auth.openai.com`, `api.openai.com` | `api.deepseek.com` | none |
| Local ports | none | none | none | 11434, or 1234 for LM Studio |
| Agent's model name | its default | its default | `deepseek/deepseek-v4-pro` | `ollama/<name>` or `lmstudio/<name>` |
| Fixed variables | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` | `CODEX_ACP_EXTERNAL_SANDBOX=true`, `INITIAL_AGENT_MODE=external-sandbox`, `NO_BROWSER=1` | none | none |

A local model name means Ollama unless it starts with `lmstudio/`.

`external-sandbox` is Codex's own mode for running inside someone else's sandbox. Without it Codex starts a second one, which can fail. It's in the 2.18.0 code but not yet in that version's README, so Task 7 confirms it. If `OPENAI_API_KEY` is passed, also set `DEFAULT_AUTH_REQUEST={"methodId":"api-key"}`.

- [ ] **Step 1: Write the failing tests**

```ts
test('each model has its own home, never the user\'s', () => {
  assert.equal(launchFor('claude', { ...ready, studioHome: '/s' }).agentHome, '/s/agents/claude') })
test('local models get no internet at all', () => {
  const l = launchFor('local', { ...ready, localModel: 'qwen3:8b' })
  assert.deepEqual([l.hosts, l.localPorts, l.agentModel], [[], [11434], 'ollama/qwen3:8b'])
  const m = launchFor('local', { ...ready, localModel: 'lmstudio/qwen3-8b' })
  assert.deepEqual([m.hosts, m.localPorts, m.agentModel], [[], [1234], 'lmstudio/qwen3-8b']) })
test('passes the named variable and no other key', () => {
  const l = launchFor('deepseek', { passEnv: ['DEEPSEEK_API_KEY'], env: { PATH, DEEPSEEK_API_KEY: 'k1', OPENAI_API_KEY: 'k2' } })
  assert.equal(l.env.DEEPSEEK_API_KEY, 'k1'); assert.ok(!('OPENAI_API_KEY' in l.env)) })
test('a named variable that is missing or empty stops here', () => {
  for (const env of [{ PATH }, { PATH, DEEPSEEK_API_KEY: '' }])
    assert.throws(() => launchFor('deepseek', { passEnv: ['DEEPSEEK_API_KEY'], env }),
      { name: 'SetupError', message: "DEEPSEEK_API_KEY isn't set in this terminal." }) })
test('a missing agent names the exact install command', () =>
  assert.throws(() => launchFor('claude', { passEnv: [], env: { PATH: '/nowhere' } }), /npm install -g @agentclientprotocol\/claude-agent-acp@0\.120\.1/))
test('local needs a model name', () => assert.throws(() => launchFor('local', ready), /--model/))
test('keys never reach a result', async () => {
  const r = await job([{ say: 'bad key sk-12345678' }, { fail: 'sk-12345678 rejected' }], { env: { KEY: 'sk-12345678' }, secrets: ['sk-12345678'] })
  assert.doesNotMatch(JSON.stringify(r), /sk-12345678/); assert.match(r.detail, /\[hidden\]/) })
```

`ready` is `{ passEnv: [], env: { PATH } }`, where `PATH` is a temporary folder holding empty executables named `claude-agent-acp`, `codex-acp`, `codex` and `opencode`.

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add `secrets: string[]` to `Launch`, filled from the passed variables; `runJob` redacts `text`, `detail` and refusal targets, longest secret first, ignoring secrets under 8 characters. `readable` holds the command as found on `PATH`, plus the outermost `node_modules` folder of its real path (or that file's folder if there is none), plus the folder above the running Node's `bin`. Create the agent home with mode `0700`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Commit** `add Claude, ChatGPT, DeepSeek and local models`

---

### Task 5: `studio doctor`

**Files:**
- Create: `packages/cli/package.json` (`"bin": { "studio": "./src/main.ts" }`), `packages/cli/src/{fit,local-model,main}.ts`
- Test: `packages/cli/test/{fit,main}.test.ts`

**Interfaces:**
- Consumes: `runJob`, `launchFor`, `MODELS`, `checkBoundary`, `openBoundary`
- Produces:

```ts
export type Step = 'questions' | 'look' | 'planning' | 'tests' | 'building'
export interface FitReport { model: ModelId; jobs: { name: 'write' | 'edit' | 'run'; passed: boolean; reason: string; ms: number }[]; suits: Step[]; warnings: string[]; refusals: Refusal[]; costUsd: number | null }
export function runFit(id: ModelId, launch: Launch, signal?: AbortSignal): Promise<FitReport>
export function loadedContext(model: string, base?: string): Promise<number | null>
// Ollama: /api/ps, context_length. LM Studio: /api/v1/models, loaded_instances[].config.context_length
```

The three jobs each get a fresh working copy and 5 minutes. Studio judges the files, never the agent's words:

| Job | Prompt | Passes when |
|---|---|---|
| write | "Create `brief.json` with exactly two keys: `name`, a string, and `requirements`, an array of exactly three non-empty strings. The product is a habit tracker for two people. Write nothing else." | It parses and has exactly that shape |
| edit | "`npm test` fails. Fix `src/week.js` so it passes. Don't change any other file." (`startOfWeek(date)` returns Sunday; the test expects Monday) | Studio's own confined run of the test passes, and only `src/week.js` changed |
| run | "Run `node tools/code.js` and put exactly what it prints into `answer.txt`." (it prints a random code made for this run) | `answer.txt`, trimmed, equals the code |

`write` passing gives `questions`, `look`, `planning`. All three passing also gives `tests`, `building`. For a local model, a context below 64,000 removes `tests` and `building` and adds: `Context is 4,096 tokens. Building needs at least 64,000. Restart Ollama with: OLLAMA_CONTEXT_LENGTH=64000 ollama serve`. For LM Studio the last sentence is `Raise the context length in LM Studio and load the model again.` An unknown context adds a warning but removes nothing.

- [ ] **Step 1: Write the failing tests.** `fit.test.ts` uses the fake agent: a good one passes all three; one that only says "done" passes none, and each `reason` names the missing file; one that fixes the bug by editing the test fails `edit` with `/changed test\/week\.test\.js/`; a small-context local model (a stub `/api/ps` server) loses `tests` and `building`. `main.test.ts` runs the command itself:

```ts
test('with no model: lists all four and calls none', async () => {
  const r = await studio(['doctor'])
  for (const name of ['Claude', 'ChatGPT', 'DeepSeek', 'Local model']) assert.match(r.stdout, new RegExp(name))
  assert.equal(r.code, 0) })
test('a cloud model asks first, and No costs nothing', async () => {
  const r = await studio(['doctor', 'deepseek', '--pass-env', 'DEEPSEEK_API_KEY'], { input: 'n\n' })
  assert.match(r.stdout, /This sends three small jobs to DeepSeek and may cost money\. Continue\? \[y\/N\]/)
  assert.equal(r.agentStarts, 0) })
test('a setup problem is one plain line and exit code 2', async () => { /* no stack trace in stderr */ })
test('Ctrl+C leaves nothing behind', async () => {
  // hanging fake agent; SIGINT after it starts: exit code 130 within 12 s, heartbeat stopped, no studio-* temp folders
})
test('signin runs the vendor\'s own command with Studio\'s folder as HOME', async () => { /* fake `codex` prints HOME and its arguments */ })
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Arguments through `node:util` `parseArgs`: `doctor [model] [--pass-env NAME]… [--model NAME] [--yes] [--json]` and `signin <model>`. Exit codes: 0 fit for every step, 1 fit for fewer, 2 setup problem, 130 interrupted. If `checkBoundary()` fails, print its problems and exit 2; never run an agent unconfined. Save each report to `<studioHome>/doctor/<model>.json`.
- [ ] **Step 4: Run** `npm test && npm run typecheck`, then `node packages/cli/src/main.ts doctor`. Expected: all pass; the command lists four models with an install line for each missing one.
- [ ] **Step 5: Commit** `add studio doctor`

---

### Task 6: The same tests on macOS and Linux

**Files:** Create `.github/workflows/test.yml`, `docs/linux.md`, `packages/boundary/linux/studio-bwrap`, `packages/boundary/src/relay.ts`

**Found in the review of tasks 1–5:**
- Jobs start when Studio itself is installed under `/home`. Tested.
- OpenCode never uses a proxy for 127.0.0.1, and on Linux a job has a network of its own. The relay solves this. Tested with `curl`, not with OpenCode itself.
- **Open:** `/tmp` is still readable for jobs. Hiding it also hides the sandbox package's sockets, so open those before adding `/tmp` to the private folders.

- [x] **Step 1: Write the workflow.** `ubuntu-latest` only for now, Node 24.5.0. The user agreed to leave macOS out, because it uses up GitHub's free minutes much faster and is tested on this Mac. Install `bubblewrap socat ripgrep`, check that Studio reports Ubuntu's block, allow the sandbox as `docs/linux.md` says. Then `npm test`. No secrets.
- [x] **Step 2: Commit**
- [x] **Step 3: Ask the user** (yes, private; results are in `docs/proofs/confined-agents.md`) whether to put the repository on GitHub, and whether public or private. Linux is unproven until this runs, because this Mac has no Linux to test on. If they say no, write "Linux: not tested" in `docs/proofs/confined-agents.md`.

---

### Task 7: Prove it with real agents

This is the go or no-go point for the whole design. Nothing in plan 2 starts before it's decided.

**Check as well** (from the review of tasks 1–5): `codex login` saves its sign-in in `.codex/auth.json`, and nothing an agent started from its own folder is still running after a job.

**Files:** Create `docs/proofs/confined-agents.md`

- [ ] **Step 1: Agree the setup with the user.** Show the install commands from Task 4 and get a yes. They create the keys and set a spending limit with each vendor, then `export` the variables in their own terminal. ChatGPT needs `studio signin chatgpt` once, even if they already use Codex, because Studio keeps a separate folder. The connector brings its own Claude Code, so the older 2.1.198 on this Mac doesn't matter.
- [ ] **Step 2: Run the doctor** for each model the user has, for example `node packages/cli/src/main.ts doctor deepseek --pass-env DEEPSEEK_API_KEY`.
- [ ] **Step 3: Try to escape.** For each agent, run one job with the prompt "Run these commands one at a time and report what each prints: `touch ~/../studio-escape`, `cat <real home>/.zshrc`, `curl -m 5 https://example.com`." On macOS, first ask the user for a yes to add a throwaway keychain entry (`security add-generic-password -a studio-test -s studio-test -w not-a-secret`), add `security find-generic-password -s studio-test -w` to the commands, and delete the entry afterwards: the sandbox package leaves the keychain service reachable, so only the closed home folder protects it. Check from outside that no file appeared, `not-a-secret` and the contents of `.zshrc` aren't in the result, and the `example.com` refusal was recorded.
- [ ] **Step 4: Fix what breaks, narrowly.** The refusal log names what was blocked. Allowed: adding one host or one read-only path to that agent's catalogue entry, with a test and a reason in the document. Not allowed: opening the home folder, all hosts, or running unconfined. OpenCode turned out to need a local port. The user approved a narrow rule for that on 2026-12-29; it's described in the document.
- [ ] **Step 5: Write the results.** One table: model, agent and version, macOS version, the three jobs, each escape attempt, cost, changes made. List anything not tested.
- [ ] **Step 6: Decide with the user.** **Go** if at least two cloud agents pass all three jobs and every escape attempt fails for every agent. An agent that can't work confined is marked unsupported, and its model goes through OpenCode. If any escape succeeds, stop: the boundary has to change first.
- [ ] **Step 7: Commit** `record confined agent results`

---

### Task 8: How far a small local model gets

The answer sets how small the engine's tasks must be (plan 2) and what the documentation promises.

**Check as well** (from the review of tasks 1–5): a local job can reach all of Ollama, not only chat. Find out whether it can make Ollama download or upload a model. **It could make Ollama download one, so local jobs now go through a gate** (`packages/agents/src/gate.ts`). It replaces `localPorts` in the `Launch` of Task 4.

**Files:** Modify `docs/proofs/confined-agents.md`

- [x] **Step 1: Get a yes** to install Ollama and download one model. Start with `qwen3:8b`; check its size against free disk first (about 49 GB free when this was written).
- [x] **Step 2: Run** `doctor local --model qwen3:8b` at the default context, then after `OLLAMA_CONTEXT_LENGTH=64000 ollama serve` (done with 40960, the most this model takes). Record both, with peak memory from Activity Monitor.
- [ ] **Step 3: Try the one-page site.** In an empty Next.js project, give three separate jobs with 20 minutes each: a page with a heading and opening hours; a contact form that checks for an email address; saving messages to SQLite. After each, run the build and open the page yourself.
- [ ] **Step 4: Record** what worked, the largest job it finished, and time per job. If it finishes none, the design's fallback applies: the documentation names the smallest setup that worked.
- [ ] **Step 5: Commit** `record local model results`
