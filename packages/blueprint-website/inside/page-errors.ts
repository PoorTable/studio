import type { Page } from '@playwright/test'

/** Leaving a page cuts off what it is loading, and some scripts say so. Nobody sees that. */
const HARMLESS = /AbortError|Failed to fetch|Failed to load resource|NetworkError|Load failed|Connection closed|ResizeObserver loop/
/** React says only a number on a built site. */
const IN_WORDS: [RegExp, string][] = [
  [/Minified React error #(?:418|423|425)\b/, 'The server and the browser made different content, for example because of a date, the time zone or a random number. Work it out on the server only, or after the page has loaded.'],
  [/Minified React error #441\b|error occurred in the Server Components render/, 'A part of the page that the server makes ended with an error, so visitors see only that something went wrong.'],
]

/** Collects what goes wrong in the code of a page and of the windows that it opens. That includes errors that end in the page "Something went wrong", because React writes them to the console. */
export function errorsOf(page: Page): Set<string> {
  const found = new Set<string>()
  const add = (text: string) => {
    const [first = ''] = text.split('\n')
    if (!HARMLESS.test(first)) found.add(IN_WORDS.find(([known]) => known.test(first))?.[1] ?? first.slice(0, 300))
  }
  page.context().on('weberror', (event) => add(`${event.error().name}: ${event.error().message}`))
  page.context().on('console', (message) => {
    if (message.type() === 'error' && /^\s*(?:Uncaught )?(?:\w*Error|\w*Exception)\b/.test(message.text())) add(message.text().trim())
  })
  return found
}

/** Waits until the page's own code has started. */
export const hasStarted = (page: Page) => page.evaluate(async () => {
  for (let turn = 0; turn < 2; turn++) await new Promise((done) => requestIdleCallback(() => setTimeout(done, 20), { timeout: 1000 }))
})
