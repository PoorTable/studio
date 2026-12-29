import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { folderIn, readPlain } from './project-files.ts'

/**
 * The shared components of a project with the comment above each one, which says how to use it.
 * Reads the files as text and runs nothing, because an agent may have written them.
 */
export async function components(folder: string): Promise<{ name: string; use: string }[]> {
  const ui = await folderIn(folder, 'src/ui')
  const exported = [...(await readPlain(join(ui, 'index.ts'))).matchAll(/^export\s*\{([^}]*)\}/gm)]
    .flatMap(([, names]) => names!.split(','))
    .map((name) => name.trim())
    .filter((name) => /^[A-Z]\w*$/.test(name))
  const uses = new Map<string, string>()
  for (const file of (await readdir(ui)).filter((name) => name.endsWith('.tsx')).toSorted()) {
    const comments = (await readPlain(join(ui, file))).matchAll(/\/\*\*((?:(?!\*\/)[^])*)\*\/\s*export (?:async )?(?:function|const) (\w+)/g)
    for (const [, comment, name] of comments) uses.set(name!, withoutStars(comment!))
  }
  return exported.map((name) => ({ name, use: uses.get(name) ?? '' })).toSorted((a, b) => (a.name < b.name ? -1 : 1))
}

const withoutStars = (comment: string) => comment.split('\n').map((line) => line.replace(/^\s*\* ?/, '').trim()).filter(Boolean).join('\n')
