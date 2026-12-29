export const REGISTRY = 'registry.npmjs.org'

interface Entry { version?: string; resolved?: string; integrity?: string; link?: boolean; inBundle?: boolean; optional?: boolean; devOptional?: boolean; os?: string[]; cpu?: string[]; libc?: string[] }
export interface Listed { path: string; version: string | undefined; mayBeMissing: boolean }

/**
 * Every package in a `package-lock.json`. Throws, in words for the user, when one doesn't come from npm's
 * registry with a fingerprint, or would lie outside of `node_modules`.
 */
export function packagesIn(lockFile: string): Listed[] {
  let packages: Record<string, Entry> | undefined
  try {
    packages = (JSON.parse(lockFile) as { packages?: Record<string, Entry> } | null)?.packages
  } catch {
    // Said below.
  }
  if (typeof packages !== 'object' || packages === null) throw new Error("The packages couldn't be installed, because package-lock.json is missing or damaged. Undo the change to it and try again.")
  return Object.entries(packages).filter(([path]) => path !== '').map(([path, entry]) => {
    if (!/^node_modules\/(?:@[\w.~-]+\/)?[\w~-][\w.~-]*(?:\/node_modules\/(?:@[\w.~-]+\/)?[\w~-][\w.~-]*)*$/.test(path) || entry.link) {
      throw new Error(`Packages may only come from ${REGISTRY}, and package-lock.json lists ${path}, which is a folder of its own. Undo that change and try again.`)
    }
    if (!entry.inBundle) {
      const from = URL.parse(entry.resolved ?? '')
      if (from?.origin !== `https://${REGISTRY}`) throw new Error(`Packages may only come from ${REGISTRY}, and package-lock.json asks for ${from?.host || entry.resolved || `${path} without saying from where`}. Undo that change and try again.`)
      if (!entry.integrity) throw new Error(`package-lock.json has no fingerprint (integrity) for ${path}. Undo that change and try again.`)
    }
    return { path, version: entry.version, mayBeMissing: isLeftOut(entry) }
  })
}

/** npm leaves out packages for other computers. One for this computer has to be there, even if the site could do without it. */
function isLeftOut({ os, cpu, libc, optional, devOptional }: Entry): boolean {
  const fits = (list: string[] | undefined, own: string) => !list || list.includes(own) || (list.every((each) => each.startsWith('!')) && !list.includes(`!${own}`))
  if (!fits(os, process.platform) || !fits(cpu, process.arch) || libc) return true
  return !os && !cpu && !!(optional || devOptional)
}
