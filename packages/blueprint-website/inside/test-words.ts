/** What tests may use of JavaScript itself. */
export const OWN_GLOBALS = new Set([
  'Array', 'Boolean', 'Buffer', 'Date', 'Infinity', 'Intl', 'JSON', 'Map', 'Math', 'NaN', 'Number', 'Object', 'Promise', 'RegExp', 'Set', 'String', 'URL', 'URLSearchParams',
  'console', 'decodeURIComponent', 'encodeURIComponent', 'isNaN', 'parseFloat', 'parseInt', 'undefined', 'expect', 'followMenu',
])

/** What tests may use of these. The rest can reach everything, or make a failure disappear. */
export const OBJECT_MEMBERS: Record<string, string[]> = { Object: ['entries', 'fromEntries', 'keys', 'values'], Promise: ['all'] }

const AS_VISITOR = 'changes or asks the page from the inside, and a visitor can\'t do that. Use getByRole, click and fill, and expect(…).toBeVisible() or toHaveJSProperty(…).'
const AFTER_FAILURE = 'lets a test go on after a failure. Use await, and let the test fail.'
const FOR_STUDIO = 'is something that only Studio does. Remove it.'

const REASONS: [RegExp, string][] = [
  [/^(?:constructor|prototype|__proto__|__\w+__|call|apply|bind)$/, 'can reach the program that runs the tests. Do it without.'],
  [/^_/, 'is an inner part of a library. Do it without.'],
  [/^(?:evaluate|evaluateAll|evaluateHandle|\$eval|\$\$eval|waitForFunction|setContent|addInitScript|addScriptTag|addStyleTag|expose\w+|dispatchEvent|newCDPSession|newBrowserCDPSession|(?:un)?route\w*|request)$/, AS_VISITOR],
  [/^(?:catch|then|finally)$/, AFTER_FAILURE],
  [/^forEach$/, 'doesn\'t wait for what it starts. Use for (const each of list) { await … }.'],
  [/^waitForTimeout$/, 'waits longer than needed, or not long enough. await expect(…) waits by itself until something is there.'],
  [/^(?:screenshot|screencast|toHaveScreenshot|toMatchSnapshot|toMatchAriaSnapshot|pdf|video|tracing|startTracing|stopTracing|saveAs|storageState|coverage|pause)$/, FOR_STUDIO],
  [/^(?:extend|configure|browserType|launch\w*|connect\w*|removeAllListeners)$/, 'changes how the tests run. Do it without.'],
]

/** What is wrong with using a part of something by this name: `page.evaluate`. */
export function memberProblem(name: string): string | undefined {
  const reason = REASONS.find(([names]) => names.test(name))?.[1]
  return reason && `${name} ${reason}`
}
