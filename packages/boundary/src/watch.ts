import { fork } from 'node:child_process'
import { beside } from './beside.ts'

const WATCHER = beside('watcher')

export interface Watch {
  /** The process group of what was started. */
  over(group: number): void
  /** The job has ended. */
  done(): void
}

/** Has a process of its own end this job in case this one is killed. `sockets` lead to its proxy, on Linux only. */
export function watchOver(job: string, sockets: string[]): Watch {
  // Out of reach of Ctrl+C, and in no folder that a job can write to.
  const watcher = fork(WATCHER, [job, ...sockets], { detached: true, cwd: import.meta.dirname, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
  watcher.on('error', () => {}) // Without it, a job still ends in every usual way.
  watcher.unref()
  watcher.channel?.unref()
  return {
    over: (group) => { if (watcher.connected) watcher.send(group, () => {}) },
    done: () => { watcher.kill('SIGKILL') },
  }
}
