/** Every page's file in a list of files. */
export const pageFiles = (files: Iterable<string>) => [...files].filter((file) => /^src\/app\/(?:.*\/)?page\.tsx?$/.test(file)).toSorted()

/** Pages with a fixed address, unlike `/habits/[id]`. The project's `tests/support/pages.ts` finds the same. */
export const fixedPages = (files: Iterable<string>) => pageFiles(files).filter((file) => !file.includes('['))

export interface FixedPage {
  file: string
  /** It sends visitors to another address, or says that there's nothing here, and does so on purpose. */
  redirects: boolean
  isMissing: boolean
}

/** Reads which pages are meant to answer with something else than themselves. The layouts around a page may decide that too. */
export async function readFixedPages(files: Iterable<string>, read: (file: string) => Promise<string>): Promise<FixedPage[]> {
  const all = new Set(files)
  return Promise.all(fixedPages(all).map(async (file) => {
    const folders = file.split('/').slice(0, -1)
    const layouts = folders.map((_, index) => `${folders.slice(0, index + 1).join('/')}/layout.tsx`).filter((each) => all.has(each))
    const code = (await Promise.all([file, ...layouts].map(read))).join('\n').replace(/\/\*[^]*?\*\/|^\s*\/\/.*$/gm, '')
    return { file, redirects: /\b(?:permanentRedirect|redirect)\s*\(/.test(code), isMissing: /\bnotFound\s*\(/.test(code) }
  }))
}

/** The page that answers at an address: `src/app/habits/[id]/page.tsx` for `/habits/1`. */
export function pageFor(path: string, files: Iterable<string>): string | undefined {
  const wanted = path.split('/').filter(Boolean)
  const fitting = pageFiles(files).filter((file) => {
    // A folder in parentheses isn't part of the address.
    const parts = file.split('/').slice(2, -1).filter((part) => !/^\(.*\)$/.test(part))
    const last = parts.at(-1) ?? ''
    if (/^\[?\[\.\.\./.test(last)) return wanted.length >= parts.length - (last.startsWith('[[') ? 1 : 0) && parts.slice(0, -1).every((part, index) => fits(part, wanted[index]!))
    return parts.length === wanted.length && parts.every((part, index) => fits(part, wanted[index]!))
  })
  // A fixed name goes before one that takes anything.
  return fitting.toSorted((a, b) => a.split('[').length - b.split('[').length || a.length - b.length)[0]
}

const fits = (part: string, wanted: string) => part.startsWith('[') || part === wanted
