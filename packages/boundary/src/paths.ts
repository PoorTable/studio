import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'

/** Whether an absolute path is one of these folders or lies in one. */
export function isInside(path: string, folders: string[]): boolean {
  return folders.some((folder) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep))
}

/**
 * What a job needs to run Node and npm. Not the whole folder above `bin`: for `~/.local/bin/node`
 * that is `~/.local`, where other programs keep their sign-ins. And only the program itself if its
 * folder holds the home folder, because opening that one would open everything.
 */
export function nodePaths(node: string, home: string): string[] {
  const folder = dirname(node)
  const packages = join(dirname(folder), 'lib', 'node_modules')
  return [isInside(home, [folder]) ? node : folder, ...(existsSync(packages) ? [packages] : [])]
}

/**
 * A folder without the ones in it that the job may write to: everything around them, one by one.
 * On Linux, opening the whole folder for reading would lie on top of them and make them read-only.
 */
export function around(folder: string, writable: string[]): string[] {
  if (writable.includes(folder)) return []
  if (!writable.some((path) => isInside(path, [folder]))) return [folder]
  return readdirSync(folder).flatMap((name) => around(join(folder, name), writable))
}
