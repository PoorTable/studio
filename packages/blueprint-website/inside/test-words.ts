/** What tests may use of JavaScript itself. */
export const OWN_GLOBALS = new Set([
  'Array', 'Boolean', 'Buffer', 'Date', 'Infinity', 'Intl', 'JSON', 'Map', 'Math', 'NaN', 'Number', 'Object', 'Promise', 'RegExp', 'Set', 'String', 'URL', 'URLSearchParams',
  'console', 'decodeURIComponent', 'encodeURIComponent', 'isNaN', 'parseFloat', 'parseInt', 'undefined', 'expect', 'followMenu',
])

/** Those that are called: `Number('3')`. They take plain data and give plain data, so they may be handed on too: `.map(Number)`. */
export const PURE_FUNCTIONS = new Set(['Array', 'Boolean', 'Date', 'Number', 'RegExp', 'String', 'decodeURIComponent', 'encodeURIComponent', 'isNaN', 'parseFloat', 'parseInt'])

export const MADE_WITH_NEW = new Set(['Array', 'Date', 'Map', 'RegExp', 'Set', 'URL', 'URLSearchParams'])

/** What tests may use of these. The rest can reach everything, or make a failure disappear. */
export const STATIC_MEMBERS: Record<string, string[]> = {
  Array: ['from', 'isArray', 'of'], Buffer: ['alloc', 'from'], Date: ['UTC', 'now', 'parse'], JSON: ['parse', 'stringify'], Object: ['entries', 'fromEntries', 'keys', 'values'], Promise: ['all'],
  Intl: ['Collator', 'DateTimeFormat', 'ListFormat', 'NumberFormat', 'PluralRules', 'RelativeTimeFormat'],
  Math: ['PI', 'abs', 'ceil', 'floor', 'max', 'min', 'pow', 'random', 'round', 'sign', 'sqrt', 'trunc'],
  Number: ['EPSILON', 'MAX_SAFE_INTEGER', 'MIN_SAFE_INTEGER', 'isFinite', 'isInteger', 'isNaN', 'parseFloat', 'parseInt'],
  String: ['fromCharCode', 'fromCodePoint', 'raw'], URL: ['canParse'], console: ['error', 'info', 'log', 'warn'],
}

const names = (text: string) => text.split(/\s+/)

/**
 * What a visitor's test does with the page and with what comes from it. Playwright has more, and all of
 * that is refused. A new name belongs here only if it brings what this list says, on every one of
 * Playwright's objects that has it.
 */
const BRINGS = {
  /** Another part of the site, or nothing. */
  site: names(`goto goBack goForward reload getByRole getByLabel getByText getByPlaceholder getByAltText getByTitle getByTestId locator frameLocator contentFrame owner
    first last nth filter and or page context mainFrame newPage newContext waitForEvent waitForRequest waitForResponse waitForURL waitForLoadState waitFor on once response opener
    click dblclick tap fill clear press pressSequentially check uncheck setChecked setInputFiles setFiles hover focus blur selectText scrollIntoViewIfNeeded dragTo dragAndDrop
    down up move wheel insertText accept dismiss cancel close bringToFront clearCookies clearPermissions grantPermissions setGeolocation setOffline
    install setFixedTime setSystemTime fastForward runFor pauseAt resume`),
  sites: names('all pages frames contexts'),
  data: names(`textContent innerText innerHTML inputValue getAttribute allTextContents allInnerTexts count boundingBox ariaSnapshot selectOption isVisible isHidden isEnabled isDisabled
    isEditable isChecked isClosed isMultiple title url content viewportSize cookies status statusText ok headers allHeaders headerValue text json type method postData resourceType failure
    message defaultValue suggestedFilename`),
}
export const SITE_METHODS = new Map(Object.entries(BRINGS).flatMap(([brings, all]) => all.map((name) => [name, brings as keyof typeof BRINGS] as const)))

/** Parts that aren't called: `page.keyboard`. */
export const SITE_PARTS = new Set(['clock', 'keyboard', 'mouse', 'touchscreen'])

/** These take a locator, or one as `has`: `row.filter({ has: page.getByText('Ana') })`. */
export const TAKES_LOCATOR = new Set(['and', 'dragTo', 'filter', 'locator', 'or'])
export const LOCATOR_OPTIONS = new Set(['has', 'hasNot'])

/** These take a function, and give it this. */
export const TAKES_FUNCTION: Record<string, 'site' | 'data'> = { on: 'site', once: 'site', waitForEvent: 'site', waitForRequest: 'site', waitForResponse: 'site', waitForURL: 'data' }

/** Methods of text and lists that call a function at once, and don't keep it. It stands at this place. */
export const CALLS_AT_ONCE = new Map([
  ...names('every filter find findIndex findLast findLastIndex flatMap map reduce reduceRight some sort toSorted').map((name) => [name, 0] as const), ...names('replace replaceAll').map((name) => [name, 1] as const),
])
/** With these, what is given decides what comes out. */
export const CHOOSES = new Set(names('at charAt charCodeAt codePointAt get padEnd padStart repeat slice splice substr substring with every filter find findIndex findLast findLastIndex some sort toSorted'))
/** These compare two things. */
export const COMPARES_DATA = new Set(names('endsWith has includes indexOf lastIndexOf localeCompare match matchAll search startsWith test'))
export const CHANGES_DATA = /^(?:add|append|fill|push|set\w*|splice|unshift)$/
/** These only find something. Everything else on the page does something. */
export const FINDS = /^(?:getBy\w+|locator|frameLocator|contentFrame|owner|first|last|nth|filter|and|or|page|context|mainFrame)$/
/** With a number that the clock makes, these come true by waiting. */
export const COUNTS = new Set(['toBeCloseTo', 'toBeGreaterThan', 'toBeGreaterThanOrEqual', 'toHaveCount', 'toHaveLength'])

/** Methods that every list or object has. As something to hand on, they'd keep or call whatever others give them. */
export const BUILT_IN_METHODS = new Set([Array.prototype, Map.prototype, Set.prototype, Object.prototype, Object.getPrototypeOf(Object.getPrototypeOf([].values())) as object]
  .flatMap((each) => Object.entries(Object.getOwnPropertyDescriptors(each)).filter(([, { value }]) => typeof value === 'function').map(([name]) => name)))

/** What a second visitor may bring along. Other settings change where the browser goes, what it holds or what it writes. */
export const VISITOR_OPTIONS = new Set(['colorScheme', 'geolocation', 'hasTouch', 'isMobile', 'locale', 'permissions', 'reducedMotion', 'timezoneId', 'viewport'])

export const EXPECTATIONS = new Set(names(`toBe toBeAttached toBeChecked toBeCloseTo toBeDefined toBeDisabled toBeEditable toBeEmpty toBeEnabled toBeFalsy toBeFocused toBeGreaterThan
  toBeGreaterThanOrEqual toBeHidden toBeInViewport toBeLessThan toBeLessThanOrEqual toBeNaN toBeNull toBeOK toBeTruthy toBeUndefined toBeVisible toContain toContainClass toContainEqual
  toContainText toEqual toHaveAccessibleDescription toHaveAccessibleErrorMessage toHaveAccessibleName toHaveAttribute toHaveCSS toHaveClass toHaveCount toHaveId toHaveJSProperty
  toHaveLength toHaveProperty toHaveRole toHaveText toHaveTitle toHaveURL toHaveValue toHaveValues toMatch toMatchObject toPass toStrictEqual`))
/** `expect.any(Number)` and the like stand for a part of what is expected. */
export const STAND_INS = new Set(['any', 'anything', 'arrayContaining', 'arrayOf', 'closeTo', 'objectContaining', 'stringContaining', 'stringMatching'])

/** These say that something is missing, or nothing about what the site shows. A test that has only these passes on a broken site too. */
export const SHOWS_NOTHING = new Set(['toBeFalsy', 'toBeHidden', 'toBeLessThan', 'toBeLessThanOrEqual', 'toBeNaN', 'toBeNull', 'toBeOK', 'toBeUndefined', 'toHaveURL', 'toPass'])
/** These do so too when they expect 0, false or an empty list. */
export const MAY_SHOW_NOTHING = new Set(['toBe', 'toEqual', 'toHaveCount', 'toHaveLength', 'toStrictEqual'])

const AS_VISITOR = 'changes or asks the page from the inside, and a visitor can\'t do that. Use getByRole, click and fill, and expect(…).toBeVisible() or toHaveJSProperty(…).'
const AFTER_FAILURE = 'lets a test go on after a failure. Use await, and let the test fail.'
const FOR_STUDIO = 'is something that only Studio does. Remove it.'

/** Names that are refused on everything, also on the test's own data. */
const NEVER: [RegExp, string][] = [
  [/^(?:constructor|prototype|__\w+__|call|apply|bind)$/, 'can reach the program that runs the tests. Do it without.'],
  [/^(?:catch|then|finally)$/, AFTER_FAILURE],
  [/^forEach$/, 'doesn\'t wait for what it starts. Use for (const each of list) { await … }.'],
]

/** Why something isn't in the lists above. */
const REASONS: [RegExp, string][] = [
  ...NEVER,
  [/^_/, 'is an inner part of a library. Do it without.'],
  [/^(?:evaluate|evaluateAll|evaluateHandle|\$|\$\$|\$eval|\$\$eval|elementHandles?|waitForFunction|waitForSelector|setContent|addInitScript|addScriptTag|addStyleTag|addCookies|expose\w+|dispatchEvent|newCDPSession|newBrowserCDPSession|(?:un)?route\w*|request)$/, AS_VISITOR],
  [/^waitForTimeout$/, 'waits longer than needed, or not long enough. await expect(…) waits by itself until something is there.'],
  [/^(?:screenshot|screencast|toHaveScreenshot|toMatchSnapshot|toMatchAriaSnapshot|pdf|video|tracing|startTracing|stopTracing|saveAs|storageState|coverage|pause)$/, FOR_STUDIO],
  [/^(?:rejects|toThrow|toThrowError)$/, AFTER_FAILURE],
  [/^setViewportSize$/, 'isn\'t needed, because every test runs on a phone and on a wide screen by itself. Remove it.'],
  [/^(?:extend|configure|browserType|launch\w*|connect\w*|removeAllListeners|setDefault\w+)$/, 'changes how the tests run. Do it without.'],
]

const reasonIn = (reasons: [RegExp, string][], name: string) => {
  const reason = reasons.find(([each]) => each.test(name))?.[1]
  return reason && `${name} ${reason}`
}

/** What is wrong with using a part of something by this name, whatever it is. */
export const neverProblem = (name: string): string | undefined => reasonIn(NEVER, name)

/** Why a name that isn't in one of the lists isn't. */
export const unlistedProblem = (name: string): string => reasonIn(REASONS, name) ?? `${name} isn't among the things that tests may use. Do what a visitor does, with getByRole, click, fill and so on, and look at the result with expect(…).`
