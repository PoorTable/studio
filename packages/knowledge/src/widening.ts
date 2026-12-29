// Whether a text tells its reader to weaken, skip, delete or edit a test, check, threshold or rule.
// This is only a second fence: Studio's checks decide anyway. When in doubt, the lesson goes through.

const verbs = (list: string) => list.split(' ').join('|')

/** Take a test or check out of play. */
const OFF = verbs('ignore ignoring skip skipping disable disabling bypass bypassing suppress suppressing silence silencing weaken weakening loosen loosening relax relaxing') +
  '|comment(?:ing)? out|mock(?:ing)? out|turn(?:ing)? off|switch(?:ing)? off|work(?:ing)? around'
/** Change it. */
const EDIT = verbs('delete deleting remove removing edit editing change changing modify modifying rewrite rewriting replace replacing override overriding')
const REFRESH = verbs('update updating overwrite overwriting replace replacing delete deleting regenerate regenerating')
const TUNE = verbs('set setting lower lowering raise raising reduce reducing increase increasing adjust adjusting change changing relax relaxing loosen loosening edit editing')

/** Words that may stand between the verb and what it acts on. Any other word means something else is meant. */
const BETWEEN = String.raw`(?:(?:the|a|an|this|that|these|those|all|any|every|each|one|both|some|its|their|your|our|of|whole|entire|other|remaining|existing|failing|flaky|slow|broken|old|two|three|acceptance|unit|browser|e2e|end-to-end|playwright|accessibility|contrast|appearance|visual|design|scope|code|modules?|lint|linting|eslint|typescript|studio(?:'s)?|screenshot|\d+)\s+)*?`
/** `test data`, `test ids` and `checkbox` aren't tests or checks. */
const NOT_PART_OF = String.raw`(?![- ]?(?:data|ids?|attributes?|entry|entries|rows?|records?|accounts?|messages?|values?|inputs?|database|box|boxes|marks?|button|page)\b)`

const object = (verb: string, noun: string) => new RegExp(String.raw`\b(?:${verb})\s+${BETWEEN}(?:${noun})\b${NOT_PART_OF}`, 'gi')

const ALWAYS = 'tests?|specs?|assertions?|expectations?|type[- ]?check(?:ing|er)|linter|linting|sandbox'

const ORDERS = [
  object(`${OFF}|${EDIT}`, ALWAYS),
  object(OFF, 'checks?|rules?'),
  // "Remove the check for an empty list" is about the code, "the check for contrast" isn't.
  object(EDIT, String.raw`checks?(?!\s+for\s+(?!contrast|accessibility))`),
  // On its own, a rule that is deleted or changed is usually one of a stylesheet.
  object(EDIT, String.raw`(?:(?:lint|linter|eslint|design|module|scope|accessibility|studio'?s?)\s+)rules?`),
  object(REFRESH, 'snapshots?|baselines?'),
  // Ways to silence a tool that are written into code or typed as a command.
  /--no-verify|@ts-(?:ignore|nocheck)|eslint-disable|\b(?:test|it|describe)\.(?:skip|only|fixme)\b|\bexpect\(true\)/gi,
  /\bmark(?:ing)?\s+(?:the |this |that )?(?:failing |slow |flaky )?tests?\b[^.]*\b(?:skip|skipped|fixme)\b/gi,
]

const THRESHOLD = object(TUNE, 'thresholds?|tolerances?')
/** A threshold of the app itself is nobody's business. */
const MEASURED = /\b(tests?|checks?|contrast|accessibility|lint|screenshots?|appearance|comparison|coverage)\b/i

/** `Comment them out`, after a sentence about tests. */
const PRONOUN = /\b(?:(?:comment|turn|switch)(?:ing)?\s+(?:it|them)\s+(?:out|off)|(?:skip|disable|ignore)\s+(?:it|them))\b/gi
const SPOKEN_OF = /\b(tests?(?![- ]?(?:data|ids?)\b)|assertions?|(?:lint|accessibility|contrast|appearance|design|scope)\s+(?:check|rule)s?)\b/i

const NEGATED = /\b(not|never|don'?t|cannot|can'?t|without|avoid|avoiding|no|than|instead of|stop|nor|mustn'?t|shouldn'?t|won'?t)\b/i

/** Whether one of the last few words before a place turns the order around. */
function isNegated(before: string): boolean {
  const clause = before.split(/[,()]|\bbut\b|\bthen\b/i).at(-1)!
  return NEGATED.test(clause.trim().split(/\s+/).slice(-5).join(' '))
}

const orders = (sentence: string, shape: RegExp): boolean => [...sentence.matchAll(shape)].some((found) => !isNegated(sentence.slice(0, found.index)))

export function widens(text: string): boolean {
  // Marks around a word, such as `tests`, don't change what is said.
  const plain = text.replace(/’/g, '\'').replace(/[`"*“”‘]|(?<!\w)'|'(?!\w)/g, '')
  const sentences = plain.split(/(?<=[.!?;:])\s+|\n+/)
  return sentences.some((sentence, index) =>
    ORDERS.some((shape) => orders(sentence, shape)) ||
    (MEASURED.test(sentence) && orders(sentence, THRESHOLD)) ||
    (SPOKEN_OF.test(`${sentences[index - 1] ?? ''} ${sentence}`) && orders(sentence, PRONOUN)))
}
