// Ends a job when the program that started it was killed and couldn't do it. It does nothing else,
// so it lives as long as that program is connected.
import { endBridges } from './linux-bridges.ts'
import { endLostJob } from './mac-jobs.ts'
import { signal } from './signal.ts'

const [job, ...sockets] = process.argv.slice(2) as [string, ...string[]]
let group: number | undefined
process.on('message', (pid: number) => { group = pid })
process.on('disconnect', async () => {
  // On Linux the whole sandbox ends with its group.
  if (group !== undefined) signal(-group, 'SIGKILL')
  if (process.platform === 'linux') endBridges(sockets)
  if (process.platform === 'darwin') await endLostJob(job).catch(() => {})
  process.exit()
})
