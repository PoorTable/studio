import type { Guide, Knowledge, Lesson, LessonSwitches, Search } from '@studio/project'
import { countsFile } from './counts.ts'
import { EVERYONE, lessonFiles, newId, type StoredLesson, type Switches } from './lessons.ts'
import { overlap, type Words } from './rank.ts'
import { holdsKey, refusal } from './refusals.ts'
import { rowsOf, searchIndex, type Rows } from './search-index.ts'
import { clean, oneLine } from './text.ts'
import { phrases, words } from './words.ts'

/** Two words at least, and enough of them that matter. Set with the searches of `test/search-set.yaml` that aren't kept aside. */
const WORDS_NEEDED = 2
const SCORE_NEEDED = 2
/** Matches far weaker than the best one are left out. */
const NEAR_BEST = 0.8
const SAME_JOB = 1.25
/**
 * What is searched for at most, from each end of a long failure: characters, and different telling
 * words. The rest is mostly the same lines over and over, and the time a search takes grows with it.
 */
const SEARCHED = 2000
const WORDS_SEARCHED = 40
/** So that apps don't start to resemble each other. */
const NO_HINTS = new Set(['questions', 'brief', 'look'])

interface Item {
  id: string
  kind: 'lesson' | 'guide'
  title: string
  text: string
  libraries: Record<string, number>
  lesson: StoredLesson | null
}

/** What ranking needs of an item, worked out once for as long as its file stays the same. */
interface Prepared extends Words { key: string; said?: Set<string> }

interface Options { folder: string; guides: Guide[]; switches: LessonSwitches }

export function openKnowledge({ folder, guides, switches }: Options): Knowledge {
  const files = lessonFiles(folder)
  const counters = countsFile(folder)
  const match = searchIndex(folder)
  const shipped: Item[] = guides.map(({ id, title, text, library, major }) =>
    ({ id, kind: 'guide', title: oneLine(title), text: clean(text), libraries: { [library]: major }, lesson: null }))
  const prepared = new WeakMap<object, Prepared>()
  const keys = new WeakMap<StoredLesson, boolean>()
  let indexed: { version: number; rows: Rows } | undefined
  let broken: string | null = null

  /** Undefined when the app is gone, null when it can't be asked. */
  function ask(app: string): Switches | null | undefined {
    try {
      return switches(app)
    } catch {
      return null
    }
  }

  function prepare(item: Item): Prepared {
    const of = item.lesson ?? item
    let found = prepared.get(of)
    if (!found) prepared.set(of, found = { key: `${item.kind}:${item.id}`, title: new Set(words(item.title)), body: new Set(words(item.text)) })
    return found
  }

  const secret = (lesson: StoredLesson): boolean => {
    let found = keys.get(lesson)
    if (found === undefined) keys.set(lesson, found = holdsKey(`${lesson.title}\n${lesson.text}`))
    return found
  }

  const asItem = (lesson: StoredLesson): Item =>
    ({ id: lesson.id, kind: 'lesson', title: lesson.title, text: lesson.text, libraries: lesson.libraries, lesson })

  /**
   * Everything there is now, with the switches of the apps written into their lessons. `usable` are the
   * ones that may be given to an agent, and `problems` are about files that are left out.
   */
  function load(): { lessons: StoredLesson[]; usable: Item[]; version: number; problems: string[] } {
    const problems: string[] = []
    let lessons: StoredLesson[] = []
    let version = -1
    try {
      const found = files.all()
      lessons = found.lessons
      version = found.version
      if (found.unreadable.length > 0) {
        const more = found.unreadable.length - 10
        problems.push(`These lesson files are skipped: ${oneLine(found.unreadable.slice(0, 10).join(', '))}${more > 0 ? ` and ${more} more` : ''}`)
      }
    } catch (error) {
      problems.push(`The lessons can't be read: ${(error as Error).message}`)
    }
    const asked = new Map<string, Switches | null | undefined>()
    const stale: string[] = []
    lessons = lessons.map((lesson) => {
      if (lesson.app === null) return lesson
      if (!asked.has(lesson.app)) asked.set(lesson.app, ask(lesson.app))
      const now = asked.get(lesson.app)
      if (!now || (lesson.switches?.localOnly === now.localOnly && lesson.switches.shareLessons === now.shareLessons)) return lesson
      try {
        files.record(lesson, now)
      } catch {
        stale.push(`${lesson.id}.md`)
      }
      return { ...lesson, switches: { localOnly: now.localOnly, shareLessons: now.shareLessons } }
    })
    if (stale.length > 0) problems.push(`The switches of their apps couldn't be written into these lessons: ${oneLine(stale.slice(0, 10).join(', '))}`)
    const withKeys = lessons.filter(secret)
    if (withKeys.length > 0) problems.push(`These lessons look like they hold a key and aren't given to any agent: ${oneLine(withKeys.map(({ id }) => `${id}.md`).join(', '))}`)
    return { lessons, usable: [...lessons.filter((lesson) => !secret(lesson)).map(asItem), ...shipped], version, problems }
  }

  /** Whether a lesson may reach this model of this app. */
  function allowed({ app, switches: last }: StoredLesson, asking: string, cloud: boolean): boolean {
    if (app === null) return true
    const now = ask(app)
    const of = now === undefined ? last : now
    return !!of && !(of.localOnly && cloud) && (of.shareLessons || app === asking)
  }

  /** The index over all lessons and guides, brought up to date. Undefined when it can't be used. */
  function searchFor(loaded: ReturnType<typeof load>, query: string[]): Map<string, number> | undefined {
    if (indexed?.version !== loaded.version) {
      const rows = [...loaded.lessons.map(asItem), ...shipped].map(prepare)
        .map(({ key, title, body }) => ({ key, title: [...title].join(' '), body: [...body].join(' ') }))
      indexed = { version: loaded.version, rows: rowsOf(rows) }
    }
    try {
      const found = match(indexed.rows, query)
      broken = null
      return new Map(found.map((key, place) => [key, place]))
    } catch (error) {
      broken = (error as Error).message
      return undefined
    }
  }

  /** The items that share enough words with the text, best first. */
  function rank(loaded: ReturnType<typeof load>, fits: (item: Item) => boolean, text: string, needed: number, prefer: (item: Item) => number): Item[] {
    const searched = text.length > 2 * SEARCHED ? `${text.slice(0, SEARCHED)}\n${text.slice(-SEARCHED)}` : text
    const all = words(searched)
    const query = all.length > 2 * WORDS_SEARCHED ? [...all.slice(0, WORDS_SEARCHED), ...all.slice(-WORDS_SEARCHED)] : all
    const found = searchFor(loaded, query)
    if (!found) return []
    const said = phrases(searched)
    const hits = loaded.usable.flatMap((item) => {
      const entry = prepare(item)
      const place = found.get(entry.key)
      if (place === undefined || !fits(item)) return []
      let { words: shared, score } = overlap(query, entry)
      if (score < needed) return []
      // Words quoted in the same order count as one more: an error message often has only one telling word.
      if (shared === WORDS_NEEDED - 1 && !(entry.said ??= phrases(`${item.title}\n${item.text}`)).isDisjointFrom(said)) shared += 1
      return shared >= WORDS_NEEDED ? [{ item, score, place }] : []
    })
    const best = hits.reduce((most, hit) => Math.max(most, hit.score), 0)
    return hits
      .filter((hit) => hit.score >= best * NEAR_BEST)
      // The preference only orders what fits anyway.
      .sort((a, b) => b.score * prefer(b.item) - a.score * prefer(a.item) || a.place - b.place)
      .map((hit) => hit.item)
  }

  /** Whether the title of a hint may end up where a cloud model reads it. */
  function mayLeave(lesson: StoredLesson | null): boolean {
    if (lesson === null || lesson.app === null) return true
    const now = ask(lesson.app)
    const of = now === undefined ? lesson.switches : now
    return !!of && !of.localOnly
  }

  function find({ app, job, text, libraries, cloud, maxCharacters }: Search) {
    if (NO_HINTS.has(job)) return []
    const fits = (item: Item) =>
      Object.entries(libraries).every(([name, major]) => !Object.hasOwn(item.libraries, name) || item.libraries[name] === major) &&
      (item.lesson === null || allowed(item.lesson, app, cloud))
    let left = maxCharacters
    return rank(load(), fits, text, SCORE_NEEDED, (item) => (item.lesson?.job === job ? SAME_JOB : 1))
      .filter((item) => {
        const size = item.title.length + item.text.length
        if (size > left) return false
        left -= size
        return true
      })
      .slice(0, 3)
      .map(({ id, kind, title, text, lesson }) => ({ id, kind, title, text, mayLeave: mayLeave(lesson) }))
  }

  function counted({ switches: _, ...lesson }: StoredLesson, counts = counters.read().counts): Lesson {
    return { ...lesson, ...(Object.hasOwn(counts, lesson.id) ? counts[lesson.id]! : { given: 0, passed: 0 }) }
  }

  function write(lesson: StoredLesson): { saved: Lesson } | { refused: string } {
    try {
      files.write(lesson)
    } catch (error) {
      return { refused: `The lesson couldn't be written: ${(error as Error).message}` }
    }
    return { saved: counted(lesson) }
  }

  return {
    find,
    closest(text, app) {
      // An app that can't be looked up is treated as one whose model is in the cloud.
      const cloud = ask(app)?.localOnly !== true
      const fits = (item: Item) => item.lesson !== null && allowed(item.lesson, app, cloud)
      return rank(load(), fits, text, WORDS_NEEDED, () => 1).slice(0, 3).map((item) => counted(item.lesson!))
    },
    used(hints, passed) {
      try {
        const lessons = hints.filter((id) => files.one(id))
        if (lessons.length === 0) return
        counters.change((counts) => {
          for (const id of lessons) {
            const before = Object.hasOwn(counts, id) ? counts[id]! : { given: 0, passed: 0 }
            counts[id] = { given: before.given + 1, passed: before.passed + (passed ? 1 : 0) }
          }
        })
      } catch {
        // A counter is not worth stopping a task for. `problem()` names a damaged file.
      }
    },
    save(draft, facts, forbidden) {
      const title = oneLine(draft.title)
      const text = clean(draft.text)
      const refused = facts.app === EVERYONE ? `An app can't be called "${EVERYONE}".` : refusal(title, text, forbidden)
      if (refused) return { refused }
      const at = new Date().toISOString()
      const now = facts.app === null ? null : ask(facts.app)
      const kept = now ? { localOnly: now.localOnly, shareLessons: now.shareLessons } : null
      return write({ ...facts, id: newId(title, at), title, text, at, switches: kept })
    },
    list() {
      const { counts } = counters.read()
      return load().lessons.map((lesson) => counted(lesson, counts)).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
    },
    edit(id, changes) {
      // First, so that the file holds the switches as they are now.
      load()
      const lesson = files.one(id)
      if (!lesson) return { refused: 'There is no such lesson any more.' }
      const title = oneLine(changes.title)
      const text = clean(changes.text)
      const refused = refusal(title, text, [])
      return refused ? { refused } : write({ ...lesson, title, text })
    },
    remove(id) {
      try {
        if (!files.one(id)) return
        files.remove(id)
        counters.change((counts) => { delete counts[id] })
      } catch {
        // What couldn't be removed is still listed.
      }
    },
    problem() {
      const loaded = load()
      // Brings the index up to date, so that the answer is about now.
      searchFor(loaded, [])
      const all = [broken, ...loaded.problems, counters.read().damaged].filter((each) => each !== null)
      return all.length > 0 ? all.join('\n') : null
    },
  }
}
