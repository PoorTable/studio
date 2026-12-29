import { existsSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { filesIn, report, type Problem } from './files.ts'
import { readSources, type Source } from './imports.ts'

const ARCHITECTURE = 'studio/architecture.yaml'
const DATABASE = 'src/database.ts'

const sources = readSources()
const uses = readArchitecture()
report('modules', [...folderProblems(), ...[...sources].flatMap(([file, source]) => importProblems(file, source)), ...browserProblems()])

/** The feature that a file belongs to: `habits` for `src/features/habits/list.tsx`. */
function featureOf(file: string): string | undefined {
  return /^src\/features\/([^/]+)\//.exec(file)?.[1]
}

/** Which features each feature may use. */
function readArchitecture(): Map<string, string[]> {
  if (!existsSync(ARCHITECTURE)) return new Map()
  const { modules = [] } = (parse(readFileSync(ARCHITECTURE, 'utf8')) ?? {}) as { modules?: { name: string; uses?: string[] }[] }
  return new Map(modules.map(({ name, uses = [] }) => [name, uses]))
}

function folderProblems(): Problem[] {
  const features = new Map<string, string>()
  const problems: Problem[] = []
  for (const file of filesIn('src/features')) {
    const feature = featureOf(file)
    if (feature) features.set(feature, features.get(feature) ?? file)
    else problems.push({ file, line: 1, text: 'Lies outside of a feature. Move it into src/features/<name>/.' })
  }
  for (const [feature, file] of features) {
    if (!uses.has(feature)) problems.push({ file, line: 1, text: `The feature "${feature}" isn't in ${ARCHITECTURE}. Put this file into the folder of a feature that is, or add one there: { name: ${feature}, purpose: …, uses: [] }.` })
    if (!existsSync(`src/features/${feature}/index.ts`)) problems.push({ file, line: 1, text: `src/features/${feature}/index.ts is missing. Create it and export what the pages in src/app need: export { … } from './…'.` })
  }
  return problems
}

function importProblems(file: string, { imports }: Source): Problem[] {
  const feature = featureOf(file)
  return imports.flatMap(({ from, line, file: target }) => {
    const text = target && problemWith(file, feature, target, from)
    return text ? [{ file, line, text }] : []
  })
}

function problemWith(file: string, feature: string | undefined, target: string, from: string): string | undefined {
  const isUi = file.startsWith('src/ui/')
  const other = featureOf(target)
  if (isUi && (other || target === DATABASE || target.startsWith('src/app/'))) {
    return `src/ui knows nothing about the rest of the site, and this imports '${from}'. Let the component take what it shows as props.`
  }
  if (feature && target.startsWith('src/app/')) return `A feature can't import from src/app ('${from}'). Move what both need into the feature and export it from src/features/${feature}/index.ts.`
  if (file.startsWith('src/app/') && target === DATABASE) return `Pages don't use the database directly. Put the query into a function in src/features/<name>/ and export it from its index.ts.`
  if (!isUi && target.startsWith('src/ui/') && target !== 'src/ui/index.ts' && target !== 'src/ui/brand.json') return `Import shared components from '@/ui', not from '${from}'.`
  if (!other || other === feature) return undefined
  if (feature && !uses.get(feature)?.includes(other)) {
    return `"${feature}" may not use "${other}": ${ARCHITECTURE} doesn't allow it. Let the page in src/app get the data from "${other}" and pass it on as props.`
  }
  if (target !== `src/features/${other}/index.ts` || from !== `@/features/${other}`) {
    return `Reaches into "${other}" with '${from}'. Import from '@/features/${other}'. What is missing there has to be exported in src/features/${other}/index.ts.`
  }
  return undefined
}

/** Client components run in the browser, where there's no database. Next.js reports that in words that are hard to understand. */
function browserProblems(): Problem[] {
  return [...sources].filter(([, { directive }]) => directive === 'use client').flatMap(([file, { imports }]) => imports.flatMap(({ from, line, onlyTypes, file: target }) => {
    if (onlyTypes || !target || !reachesDatabase(target, new Set())) return []
    return [{ file, line, text: `This file has 'use client', so it runs in the browser, and '${from}' leads to the database. Get the data in a server component and pass it on as props. To change data, import from a file that starts with 'use server'.` }]
  }))
}

function reachesDatabase(file: string, seen: Set<string>): boolean {
  if (file === DATABASE) return true
  const source = sources.get(file)
  if (!source || source.directive === 'use server' || seen.has(file)) return false
  seen.add(file)
  return source.imports.some(({ onlyTypes, file: next }) => !onlyTypes && next !== undefined && reachesDatabase(next, seen))
}
