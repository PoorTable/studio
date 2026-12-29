import { realpathSync } from 'node:fs'
import { delimiter, isAbsolute, relative } from 'node:path'

/**
 * PATH for programs that Studio itself runs on a project, such as Git. `npm run` and others put the
 * project's own folder of programs on it, and an agent could have placed a `git` there.
 */
export function pathOutside(folder: string, path = process.env.PATH ?? ''): string {
  const project = realpathSync(folder)
  return path.split(delimiter).filter((entry) => {
    if (!isAbsolute(entry)) return false
    try {
      const way = relative(project, realpathSync(entry))
      return way === '..' || way.startsWith('../')
    } catch {
      return false // It isn't there.
    }
  }).join(delimiter)
}
