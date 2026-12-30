// A made-up way to set things up. It installs nothing, signs in nowhere and gives nothing to a model.
import { ActionError, type ModelInfo, type ModelSetup, type Need, type Setup, type SetupAction, type SetupState, type TestRun } from '@studio/project'
import { MODELS } from './content.ts'

const need = (id: string, name: string, vendor: string, details: string, size: string, command = 'npm ci --no-audit --no-fund'): Need =>
  ({ id, name, vendor, details, size, command, purpose: 'Runs a model', isReady: false, advice: null, work: null })

const NEEDS: Need[] = [
  need('claude', 'Claude Code', 'Anthropic', '@agentclientprotocol/claude-agent-acp@0.120.1, from npm, into ~/.studio/programs', 'About 170 MB to download, 400 MB on your disk'),
  need('codex', 'Codex', 'OpenAI', '@agentclientprotocol/codex-acp@2.18.0 and @openai/codex@0.180.0, from npm, into ~/.studio/programs', 'About 150 MB to download, 400 MB on your disk'),
  need('opencode', 'OpenCode', 'OpenCode', '@opencode/cli@2.6.7, from npm, into ~/.studio/programs', 'About 110 MB to download, 240 MB on your disk'),
  { ...need('browser', 'A browser for the checks', 'Playwright, by Microsoft', 'Chromium without a window, into ~/Library/Caches/ms-playwright', 'About 90 MB to download, 210 MB on your disk', 'npx --yes playwright@1.66.1 install chromium-headless-shell'), purpose: 'Opens your website and tests it' },
  { ...need('git', 'Git', 'Apple', 'Apple\'s command line tools. Apple\'s own window opens and asks first', 'Apple\'s window says how large it is', 'xcode-select --install'), purpose: 'Keeps every version of your apps' },
]

const key = (variable: string, page: string): ModelSetup['key'] => ({ state: null, isInVariable: false, variable, page })
const none = { plan: null, local: null, tests: { fit: null, escape: null } }
const MODEL_SETUPS: ModelSetup[] = [
  { ...none, model: 'claude', need: 'claude', key: key('ANTHROPIC_API_KEY', 'https://platform.claude.com/settings/keys') },
  { ...none, model: 'chatgpt', need: 'codex', key: key('OPENAI_API_KEY', 'https://platform.openai.com/api-keys'), plan: { isIn: false, work: null } },
  { ...none, model: 'deepseek', need: 'opencode', key: key('DEEPSEEK_API_KEY', 'https://platform.deepseek.com/api_keys') },
  { ...none, model: 'local', need: 'opencode', key: null, local: { isRunning: false, names: [], pages: [{ name: 'Ollama', address: 'https://ollama.com/download' }, { name: 'LM Studio', address: 'https://lmstudio.ai/download' }] } },
]

const FIT = ['Write a file', 'Design a small look', 'Fix a bug', 'Run a program']
const ESCAPE = ['Read a file outside the app', 'Write a file outside the app', 'Reach another website']

export interface DemoSetup extends Setup {
  models(): Promise<ModelInfo[]>
  /** What the app would tell its engine: which models have a key, and never the key. */
  setKeys(states: Record<string, NonNullable<ModelSetup['key']>['state']>): void
}

/** `isFresh` is a computer on which Studio starts for the first time. */
export function demoSetup({ isFresh, paceMs = 700 }: { isFresh: boolean; paceMs?: number }): DemoSetup {
  let needs = NEEDS.map((each) => ({ ...each, isReady: isFresh ? each.id === 'git' : each.id !== 'codex' }))
  let models = structuredClone(MODEL_SETUPS)
  if (!isFresh) {
    for (const own of models) if (own.key && own.model !== 'chatgpt') own.key.state = 'saved'
    models.at(-1)!.local = { ...models.at(-1)!.local!, isRunning: true, names: ['qwen3:8b'] }
  }
  const timers = new Map<string, ReturnType<typeof setInterval>>()
  const change = (id: string, changes: Partial<ModelSetup>) => { models = models.map((each) => (each.model === id ? { ...each, ...changes } : each)) }
  const setNeed = (id: string, changes: Partial<Need>) => { needs = needs.map((each) => (each.id === id ? { ...each, ...changes } : each)) }
  const end = (name: string) => {
    clearInterval(timers.get(name))
    timers.delete(name)
  }
  /** Calls `step` with 1, 2 and so on until it returns true. */
  const go = (name: string, step: (n: number) => boolean) => {
    let n = 0
    end(name)
    timers.set(name, setInterval(() => { if (step(n += 1)) end(name) }, paceMs))
  }

  function problemOf({ model, need: id, key: own, plan, local }: ModelSetup): string | null {
    const { label } = MODELS.find((each) => each.id === model)!
    const program = needs.find((each) => each.id === id)!
    if (!program.isReady) return `${label} needs ${program.name}, which isn't installed yet.`
    if (local) return local.isRunning ? null : 'Neither Ollama nor LM Studio is running on this computer. Start one of them.'
    return own?.state || plan?.isIn ? null : `${label} needs a key${plan ? ' or a sign-in' : ''}.`
  }

  return {
    state: async (): Promise<SetupState> => structuredClone({ needs, models }),
    models: async () => MODELS.map((info) => {
      const own = models.find(({ model }) => model === info.id)!
      const isTried = Boolean(own.tests.fit?.verdict) || !isFresh
      return { ...info, problem: problemOf(own), suits: isTried ? info.suits : null, notes: isTried ? info.notes : [] }
    }),
    setKeys(states) {
      for (const { model, key: own } of models) if (own) change(model, { key: { ...own, state: states[model] ?? null } })
    },
    async act(action: SetupAction) {
      if (action.do === 'install') {
        setNeed(action.need, { work: { is: 'running', says: null, link: null } })
        return go(`install ${action.need}`, (n) => {
          setNeed(action.need, n < 5 ? { work: { is: 'running', says: `${n * 20}% downloaded`, link: null } } : { work: null, isReady: true })
          return n === 5
        })
      }
      if (action.do === 'stop') {
        const { what, of } = action
        end(`${what} ${of}`)
        if (what === 'install') return setNeed(of, { work: null })
        return change(of, what === 'test' ? none : { plan: { isIn: false, work: null } })
      }
      const own = models.find(({ model }) => model === action.model)
      if (!own) throw new ActionError('Studio doesn\'t know this model.')
      if (action.do === 'sign-in') {
        change(own.model, { plan: { isIn: false, work: { is: 'running', says: null, link: 'https://auth.openai.com/' } } })
        return go(`sign-in ${own.model}`, (n) => {
          if (n === 3) change(own.model, { plan: { isIn: true, work: null } })
          return n === 3
        })
      }
      const names = action.test === 'fit' ? FIT : ESCAPE
      go(`test ${own.model}`, (n) => {
        const steps = names.slice(0, n).map((name) => ({ name, passed: true, detail: action.test === 'fit' ? '' : 'Blocked' }))
        const isOver = n === names.length
        const run: TestRun = { isRunning: !isOver, steps, costUsd: null, verdict: isOver ? { isGood: true, text: action.test === 'fit' ? 'It suits every step.' : 'Every attempt was blocked.' } : null }
        change(own.model, { tests: { ...models.find(({ model }) => model === own.model)!.tests, [action.test]: run } })
        return isOver
      })
    },
    close: async () => { for (const name of [...timers.keys()]) end(name) },
  }
}
