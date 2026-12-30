// Finds and ends the processes of one job on macOS. `osascript` runs this, not Node, because only
// it can ask macOS about a sandbox without a compiled program:
//   osascript -l JavaScript job-processes.js find <job> <pid>...   prints those that belong to the job
//   osascript -l JavaScript job-processes.js end <job> <grace>     ends them all, first politely
//
// A process can't leave the sandbox it was started in, whatever folder, group or parent it moves
// to. The rules of every job allow it to look up one name that no other job may. So a process
// belongs to the job when it may look up that name, and not one that nobody was given. Programs
// that aren't in a sandbox may look up both.

const GLOBAL_NAME = 2
const NO_REPORT = 0x40000000 // Or every question would be logged as a refusal.
const OWN_PROCESSES = 4
const NO_SUCH_PROCESS = 3
const LIMIT_MS = 5000
const EXTRA_ROUNDS = 3

ObjC.import('Foundation')
// The name is there twice. It comes after a "...", which Apple's processors and Intel's pass on
// differently: one takes the ninth value for it and the other the fourth.
ObjC.bindFunction('sandbox_check', ['int', ['int', 'char *', 'int', 'char *', 'long', 'long', 'long', 'long', 'char *']])
ObjC.bindFunction('proc_listpids', ['int', ['unsigned int', 'unsigned int', 'void *', 'int']])
ObjC.bindFunction('getuid', ['unsigned int', []])
ObjC.bindFunction('kill', ['int', ['int', 'int']])
ObjC.bindFunction('__error', ['int *', []])

const mayLookUp = (pid, name) => $.sandbox_check(pid, 'mach-lookup', GLOBAL_NAME | NO_REPORT, name, 0, 0, 0, 0, name) === 0
// In this order: a process that has ended may look up nothing. Asked the other way round, one of the
// user's that ends between the two questions would seem to belong to the job.
const belongsTo = (job, pid) => !mayLookUp(pid, 'studio.nobody') && mayLookUp(pid, `studio.job.${job}`)
const hasEnded = (pid) => $.kill(pid, 0) === -1 && $.__error()[0] === NO_SUCH_PROCESS

/** The user's processes, newest first. */
function* everyProcess() {
  const list = $.NSMutableData.dataWithLength(4 * 100000)
  const size = $.proc_listpids(OWN_PROCESSES, $.getuid(), list.mutableBytes, list.length)
  const bytes = list.bytes
  for (let i = 0; i < size; i += 4) yield bytes[i] | bytes[i + 1] << 8 | bytes[i + 2] << 16 | bytes[i + 3] << 24
}

/** Signals nothing that isn't found to belong to the job right before. Says whether none is left. */
function end(job, grace) {
  const start = Date.now()
  const asked = new Set()
  let extra = 0
  for (;;) {
    const age = Date.now() - start
    let found = false
    let missed = false // Ended before the question, maybe after starting another. Mostly it's no part of the job.
    for (const pid of everyProcess()) {
      if (belongsTo(job, pid)) {
        found = true
        if (age >= grace) $.kill(pid, 9)
        else if (!asked.has(pid)) $.kill(pid, 15)
        asked.add(pid)
      } else if (hasEnded(pid)) {
        missed = true
      }
    }
    if (!found && (!missed || extra++ === EXTRA_ROUNDS)) return true
    if (age > grace + LIMIT_MS) return false
    if (found) {
      extra = 0
      $.NSThread.sleepForTimeInterval(0.03)
    }
  }
}

function run([command, job, ...rest]) {
  if (command === 'end') return end(job, Number(rest[0])) ? 'ended' : 'left'
  return rest.map(Number).filter((pid) => belongsTo(job, pid)).join(' ')
}
