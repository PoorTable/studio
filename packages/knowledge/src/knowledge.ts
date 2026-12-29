import type { Guide, Knowledge, Lesson, LessonSwitches, Search } from '@studio/project'
import { countsFile } from './counts.ts'
import { lessonFiles, newId, type StoredLesson } from './lessons.ts'
import { overlap } from './rank.ts'
import { holdsKey, refusal } from './refusals.ts'
import { searchIndex, type Entry } from './search-index.ts'
import { clean, oneLine } from './text.ts'
import { phrases, words } from './words.ts'

/** Two words at least, and enough of them that matter. Set with the searches of `test/search-set.yaml` that aren't kept aside. */
const WORDS_NEEDED = 2
const SCORE_NEEDED = 2
/** Matches far weaker than the best one are left out. */
const NEAR_BEST = 0.8
const SAME_JOB = 1.25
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

interface Options { folder: string; guides: Guide[]; switches: LessonSwitches }

export function openKnowledge({ folder, guides, switches }: Options): Knowledge {
  const files = lessonFiles(folder)
  const counters = countsFile(folder)
  const match = searchIndex(folder)
  const shipped: Item[] = guides.map(({ id, title, text, library, major }) =>
    ({ id, kind: 'guide', title: oneLine(title), text: clean(text), libraries: { [library]: major }, lesson: null }))
  let broken: string | null = null

  /** Everything there is now. `problems` are about files that are left out. */
  function load(): { lessons: StoredLesson[]; items: Item[]; problems: string[] } {
    const problems: string[] = []
    let lessons: StoredLesson[] = []
    try {
      const found = files.all()
      lessons = found.lessons
      if (found.unreadable.length > 0) problems.push(`These lesson files can't be read and are skipped: ${oneLine(found.unreadable.join(', '))}`)
    } catch (error) {
      problems.push(`The lessons can't be read: ${(error as Error).message}`)
    }
    const secret = lessons.filter((lesson) => holdsKey(`${lesson.title}\n${lesson.text}`))
    if (secret.length > 0) problems.push(`These lessons look like they hold a key and aren't given to any agent: ${oneLine(secret.map(({ id }) => `${id}.md`).join(', '))}`)
    const own: Item[] = lessons.filter((lesson) => !secret.includes(lesson))
      .map((lesson) => ({ id: lesson.id, kind: 'lesson', title: lesson.title, text: lesson.text, libraries: lesson.libraries, lesson }))
    return { lessons, items: [...own, ...shipped], problems }
  }

  /** Whether a lesson may reach this app's model. */
  function allowed({ app }: StoredLesson, asking: string, cloud: boolean): boolean {
    if (app === null) return true
    try {
      const of = switches(app)
      if (!of) return !cloud
      return !(of.localOnly && cloud) && (of.shareLessons || app === asking)
    } catch {
      return false
    }
  }

  /** The items that share enough words with the text, best first. */
  function rank(items: Item[], text: string, needed: number, prefer: (item: Item) => number): Item[] {
    const query = words(text)
    const said = phrases(text)
    const entries: Entry[] = items.map((item) => ({ key: `${item.kind}:${item.id}`, title: words(item.title), body: words(item.text) }))
    let order: string[]
    try {
      order = match(entries, query)
      broken = null
    } catch (error) {
      broken = (error as Error).message
      return []
    }
    const place = new Map(order.map((key, index) => [key, index]))
    const hits = items.flatMap((item, index) => {
      const entry = entries[index]!
      const at = place.get(entry.key)
      if (at === undefined) return []
      const found = overlap(query, entry, !phrases(`${item.title}\n${item.text}`).isDisjointFrom(said))
      return found.words >= WORDS_NEEDED && found.score >= needed ? [{ item, at, score: found.score }] : []
    })
    const best = Math.max(0, ...hits.map((hit) => hit.score))
    return hits
      .filter((hit) => hit.score >= best * NEAR_BEST)
      // The preference only orders what fits anyway.
      .sort((a, b) => b.score * prefer(b.item) - a.score * prefer(a.item) || a.at - b.at)
      .map((hit) => hit.item)
  }

  function find({ app, job, text, libraries, cloud, maxCharacters }: Search) {
    if (NO_HINTS.has(job)) return []
    const fits = (item: Item) =>
      Object.entries(libraries).every(([name, major]) => !Object.hasOwn(item.libraries, name) || item.libraries[name] === major) &&
      (item.lesson === null || allowed(item.lesson, app, cloud))
    let left = maxCharacters
    return rank(load().items.filter(fits), text, SCORE_NEEDED, (item) => (item.lesson?.job === job ? SAME_JOB : 1))
      .filter((item) => {
        const size = item.title.length + item.text.length
        if (size > left) return false
        left -= size
        return true
      })
      .slice(0, 3)
      .map(({ id, kind, title, text }) => ({ id, kind, title, text }))
  }

  const counted = (lesson: StoredLesson, counts = counters.read().counts): Lesson =>
    ({ ...lesson, ...(Object.hasOwn(counts, lesson.id) ? counts[lesson.id]! : { given: 0, passed: 0 }) })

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
      let localOnly = false
      try {
        localOnly = switches(app)?.localOnly === true
      } catch {
        // An app that can't be looked up is treated as one whose model is in the cloud.
      }
      const items = load().items.filter((item) => item.lesson !== null && allowed(item.lesson, app, !localOnly))
      return rank(items, text, WORDS_NEEDED, () => 1).slice(0, 3).map((item) => counted(item.lesson!))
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
      const refused = refusal(title, text, forbidden)
      if (refused) return { refused }
      const at = new Date().toISOString()
      return write({ ...facts, id: newId(title, at), title, text, at })
    },
    list() {
      const { counts } = counters.read()
      return load().lessons.map((lesson) => counted(lesson, counts)).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
    },
    edit(id, changes) {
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
      const { items, problems } = load()
      // Brings the index up to date, so that the answer is about now.
      rank(items, '', 0, () => 1)
      const all = [broken, ...problems, counters.read().damaged].filter((each) => each !== null)
      return all.length > 0 ? all.join('\n') : null
    },
  }
}
