const set = (words: string) => new Set(words.split(/\s+/).map(stem))

const IRREGULAR: Record<string, string> = { sent: 'send', built: 'build', kept: 'keep', shown: 'show', chosen: 'choose', written: 'write', wrote: 'write', hidden: 'hide', ran: 'run', lost: 'lose', held: 'hold', broken: 'break' }

/** Takes off the common English endings, so that `saved`, `saves` and `saving` meet. */
function stem(word: string): string {
  if (Object.hasOwn(IRREGULAR, word)) word = IRREGULAR[word]!
  if (word.length > 4 && word.endsWith('ies')) word = `${word.slice(0, -3)}y`
  else if (word.length > 4 && word.endsWith('sses')) word = word.slice(0, -2)
  else if (word.length > 3 && /[^siu]s$/.test(word)) word = word.slice(0, -1)
  const ending = word.length > 5 && word.endsWith('ing') ? 3 : word.length > 4 && word.endsWith('ed') ? 2 : 0
  if (ending) word = word.slice(0, -ending).replace(/([bdgmnprt])\1$/, '$1')
  return word.length > 3 && word.endsWith('e') ? word.slice(0, -1) : word
}

/** Words that turn up in any brief or failure and so say nothing about what it is about. */
const EMPTY = set(`
  a about after again all also although always am an and another any are as at back be because been before being
  below between both but by can cannot could did do does doing done down during each either else even ever every
  few for from further get gets go goes going had has have having he her here hers him his how however i if in into
  is it its itself just least less let like made make makes many may me might more most much must my need needs neither
  never new next no nobody none nor not nothing now of off on once one only onto or other otherwise our out over own
  per put same say says see sees seen shall she should show shows shown so some someone something still such take
  takes than that the their theirs them then there these they thing things this those three through to too two under
  until up upon us use used uses using very want wants was way we well were what when where whether which while who
  whom whose why will with within without would yet you your first second
  page pages site website web app application user users visitor visitors people person owner screen
  error errors warning fail fails failed failure expect expected received exceeded timeout found occurred
  src tsx ts js json http https localhost
`)

/** Words that half of all web work uses. Two of them alone don't make a match. */
const COMMON = set(`
  add address build built change client code component data database date element entry field file form function
  list load name read render route row save send server set test text time title type value write button input
  item link message open click run create work works
`)

/** The words that carry meaning, stemmed, each once. `useState` also counts as `state`. */
export function words(text: string): string[] {
  const whole = text.match(/[\p{L}\p{N}]+/gu) ?? []
  const parts = whole.flatMap((word) => {
    const split = word.split(/(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u)
    return split.length > 1 ? [word, ...split] : [word]
  })
  const found = parts.map((word) => word.toLowerCase())
    .filter((word) => word.length > 1 && word.length <= 40 && !/^\p{N}+$/u.test(word))
    .map(stem)
    .filter((word) => !EMPTY.has(word))
  return [...new Set(found)]
}

const telling = new Map<string, boolean>()

function isTelling(word: string): boolean {
  let known = telling.get(word)
  if (known === undefined) {
    known = words(word).some((each) => weight(each) === 1)
    if (telling.size < 100_000) telling.set(word, known)
  }
  return known
}

/** Runs of three words as they stand that hold at least one telling word, such as `no such table`. */
export function phrases(text: string): Set<string> {
  const whole = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const found = new Set<string>()
  for (let at = 0; at + 3 <= whole.length; at += 1) {
    const run = whole.slice(at, at + 3)
    if (run.some(isTelling)) found.add(run.join(' '))
  }
  return found
}

export const weight = (word: string): number => (COMMON.has(word) ? 0.5 : 1)
