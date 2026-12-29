// Ends a job when the process that started it is gone without a word, as after `kill -9`. Nothing
// else could then: the job is out of reach of Ctrl+C, and its limits don't end with Studio.
import { endLostJob } from './mac-jobs.ts'
import { signal } from './signal.ts'

export interface Watched {
  /** The unique name of what was started. */
  job: string
  /** Its process group, once there is one. */
  group?: number
}

let watched: Watched | undefined
process.on('message', (message: Watched) => { watched = message })
process.on('disconnect', async () => {
  if (watched && process.platform === 'darwin') await endLostJob(watched.job).catch(() => {}) // Nobody is left to hear of it.
  // On Linux the sandbox ends with this group.
  else if (watched?.group) signal(-watched.group, 'SIGKILL')
  process.exit()
})
