import { TEXT_PAIRS, type ColorName, type Direction } from '@studio/project'
import { contrast } from './contrast.ts'
import { fontNamed, FONTS } from './fonts.ts'

const FOR_TEXT = 4.5
const FOR_FOCUS = 3

/** What keeps a direction from being used, in words for whoever chose its colors and fonts. */
export function lookProblems({ colors, fonts }: Direction): string[] {
  const tooClose = (front: ColorName, back: ColorName, needed: number) => {
    const ratio = contrast(colors[front], colors[back])
    if (ratio >= needed) return []
    // Rounded down, so that 4.49 doesn't read as enough.
    const shown = Math.floor(ratio * 100) / 100
    const isDark = contrast(colors[back], '#ffffff') > contrast(colors[back], '#000000')
    const advice = isDark ? `Make ${front} lighter or ${back} darker.` : `Make ${front} darker or ${back} lighter.`
    return [`${front} (${colors[front]}) on ${back} (${colors[back]}) has a contrast of ${shown} to 1 and needs ${needed} to 1. ${advice}`]
  }
  const names = (onlyBody: boolean) => FONTS.filter(({ body }) => body || !onlyBody).map(({ name }) => name).join(', ')
  const body = fontNamed(fonts.body)
  return [
    ...TEXT_PAIRS.flatMap(([front, back]) => tooClose(front, back, FOR_TEXT)),
    ...tooClose('focus', 'background', FOR_FOCUS),
    ...(fontNamed(fonts.heading) ? [] : [`There's no font called "${fonts.heading}". For headings, use one of these: ${names(false)}.`]),
    ...(body?.body ? [] : [`${body ? `"${fonts.body}" is hard to read in long texts` : `There's no font called "${fonts.body}"`}. For body text, use one of these: ${names(true)}.`]),
  ]
}
