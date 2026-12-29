import { randomUUID } from 'node:crypto'
import { rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { ownFolder } from './files.ts'
import { gather } from './gather.ts'
import { indexPage, taskPage } from './pages.ts'

/**
 * Writes `studio/evidence/index.html` and one page for each task, and returns their paths. All are written
 * beside the old ones first, so that a page that fails leaves no other with old content.
 */
export async function writeReports(project: string): Promise<string[]> {
  const root = resolve(project)
  if (!(await stat(root)).isDirectory()) throw new Error(`${root} is no folder.`)
  await ownFolder(root, 'studio/evidence')
  const report = await gather(root)
  const pages = [
    { folder: 'studio/evidence', render: () => indexPage(report) },
    ...report.tasks.filter((each) => each.page).map((task) => ({ folder: `studio/evidence/${task.id}`, render: () => taskPage(report, task) })),
  ]
  const failures: string[] = []
  // An old page must not stay, or it could still say that all is well. This removes files and links only,
  // and nothing in a folder that turned out to be a link.
  const failed = async (file: string, error: unknown, ownsFolder: boolean) => {
    failures.push(`${file}: ${(error as Error).message}`)
    if (ownsFolder) await unlink(file).catch(() => {})
  }
  const drafts: { draft: string; file: string }[] = []
  for (const { folder, render } of pages) {
    const file = join(root, folder, 'index.html')
    const draft = `${file}.${randomUUID()}.tmp`
    let owned = false
    try {
      await ownFolder(root, folder)
      owned = true
      await writeFile(draft, render(), { flag: 'wx' })
      drafts.push({ draft, file })
    } catch (error) {
      await rm(draft, { force: true }).catch(() => {})
      await failed(file, error, owned)
    }
  }
  const written: string[] = []
  for (const { draft, file } of drafts) {
    try {
      // Renaming replaces a link instead of writing through it.
      await rename(draft, file)
      written.push(file)
    } catch (error) {
      await rm(draft, { force: true })
      await failed(file, error, true)
    }
  }
  if (failures.length > 0) throw new Error(`Some report pages couldn't be written:\n${failures.join('\n')}`)
  return written
}
