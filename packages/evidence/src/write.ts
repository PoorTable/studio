import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ownFolder, replaceFile } from './files.ts'
import { gather } from './gather.ts'
import { indexPage, taskPage } from './pages.ts'

/** Writes `studio/evidence/index.html` and one page for each task, and returns their paths. */
export async function writeReports(project: string): Promise<string[]> {
  const root = resolve(project)
  if (!(await stat(root)).isDirectory()) throw new Error(`${root} is no folder.`)
  await ownFolder(root, 'studio/evidence')
  const report = await gather(root)
  const written = [join(root, 'studio/evidence/index.html')]
  await replaceFile(written[0]!, indexPage(report))
  for (const task of report.tasks.filter((each) => each.page)) {
    await ownFolder(root, `studio/evidence/${task.id}`)
    const file = join(root, `studio/evidence/${task.id}/index.html`)
    await replaceFile(file, taskPage(report, task))
    written.push(file)
  }
  return written
}
