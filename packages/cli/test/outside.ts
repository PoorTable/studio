// What can be seen of a running Studio from outside, without special rights: its programs and their connections.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export interface Program { pid: number; command: string }

const run = async (program: string, args: string[]) =>
  (await promisify(execFile)(program, args, { maxBuffer: 1e8 }).catch((error: { stdout?: string; code?: unknown }) => {
    if (typeof error.code === 'number') return { stdout: error.stdout ?? '' } // Nothing found is an error for `lsof`.
    throw error
  })).stdout

async function all(): Promise<(Program & { parent: number })[]> {
  return (await run('ps', ['-axo', 'pid=,ppid=,command='])).split('\n').flatMap((line) => {
    const [, pid, parent, command] = /^ *(\d+) +(\d+) (.*)$/.exec(line) ?? []
    return pid ? [{ pid: Number(pid), parent: Number(parent), command: command! }] : []
  })
}

/** A program and everything below it. */
export async function programsOf(root: number): Promise<Program[]> {
  const programs = await all()
  const found = programs.filter(({ pid }) => pid === root)
  for (const { pid } of found) found.push(...programs.filter(({ parent }) => parent === pid))
  return found.map(({ pid, command }) => ({ pid, command }))
}

/** Those of these programs that still run, and any other that has the folder in its command. */
export async function stillRunning(before: Program[], folder: string): Promise<string[]> {
  return (await all()).filter(({ pid, command }) => command.includes(folder) || before.some((each) => each.pid === pid && each.command === command)).map(({ command }) => command.slice(0, 200))
}

/** Where these programs are connected to right now, as `address port`. */
async function connectionsOf(programs: Program[]): Promise<string[]> {
  const pids = programs.map(({ pid }) => pid)
  const [output, shape] = process.platform === 'darwin'
    ? [await run('/usr/sbin/lsof', ['-nP', '-i', '-a', '-p', pids.join(), '-Fn']), /->(.+):(\d+)$/]
    : [(await run('ss', ['-Htunp'])).split('\n').filter((line) => pids.some((pid) => line.includes(`pid=${pid},`))).map((line) => line.replace(/\s+users:.*$/, '')).join('\n'), /\s(\S+):(\d+)$/]
  return output.split('\n').flatMap((line) => {
    const [, address, port] = (shape as RegExp).exec(line) ?? []
    return address ? [`${address} ${port}`] : []
  })
}

/** Looks at the connections again and again until it's stopped. A short one can stay unseen. */
export function watchConnections(root: () => number | undefined): { seen: { at: number; to: string }[]; looks(): number; stop(): Promise<void> } {
  const seen: { at: number; to: string }[] = []
  let [isOver, looks] = [false, 0]
  const watching = (async () => {
    while (!isOver) {
      const pid = root()
      const programs = pid === undefined ? [] : await programsOf(pid)
      if (programs.length > 0) {
        for (const to of await connectionsOf(programs)) seen.push({ at: Date.now(), to })
        looks++
      }
      await new Promise((wait) => setTimeout(wait, 250))
    }
  })()
  watching.catch(() => {}) // `stop` reports it.
  return { seen, looks: () => looks, stop: () => (isOver = true, watching) }
}

export const isHere = (to: string) => /^(?:localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|\[?::ffff:127\.0\.0\.1\]?) /.test(to)
