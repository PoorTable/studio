import type { App } from '../app.ts'
import type { JobStep, Step } from '../next.ts'
import { runWritingJob, type WritingJob } from '../writing.ts'
import { briefJob } from './brief.ts'
import { build } from './build.ts'
import { checkChanges, checkWork, confirmTests } from './check.ts'
import { disputeJob } from './dispute.ts'
import { lessonJob } from './lesson.ts'
import { lookJob } from './look.ts'
import { planJob } from './plan.ts'
import { applyLook, prepare, report, save, saveBrief } from './project.ts'
import { questionJob } from './questions.ts'
import { testsJob } from './tests.ts'

/** Does one step. What it achieves is in the journal afterwards. */
export async function perform(app: App, step: Step): Promise<void> {
  if (step.do === 'note') return app.append(step.event)
  if (step.do === 'save') return save(app)
  if (app.record.commit) {
    // The user may have worked on the project in the meantime. Everything goes on from their version.
    const theirs = await app.repository.until(app.signal).changedByUser(app.record.commit)
    if (theirs) return app.append({ is: 'adopted', commit: theirs })
  }
  switch (step.do) {
    case 'job': return step.job === 'build' ? build(app, step) : runWritingJob(app, step, await writingJob(app, step))
    case 'prepare': return prepare(app)
    case 'save-brief': return saveBrief(app)
    case 'apply-look': return applyLook(app)
    case 'confirm-tests': return confirmTests(app, step.task)
    case 'check-work': return checkWork(app, step.task)
    case 'check-changes': return checkChanges(app)
    case 'report': return report(app)
  }
}

function writingJob(app: App, step: JobStep): WritingJob | Promise<WritingJob> {
  switch (step.job) {
    case 'questions': return questionJob(app)
    case 'brief': return briefJob(app)
    case 'look': return lookJob(app)
    case 'plan': return planJob(app, step)
    case 'tests': return testsJob(app, step)
    case 'dispute': return disputeJob(app, step)
    case 'lesson': return lessonJob(app)
    case 'build': throw new Error('Building is not a writing job.')
  }
}
