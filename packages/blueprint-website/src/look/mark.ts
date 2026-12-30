import type { Direction } from '@studio/project'

/** A shape in a square of 32 by 32, in one of the direction's colors. */
export interface Shape { d: string; color: 'primary' | 'accent' | 'background' }

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`

const MARKS: Record<Direction['corners'], Shape[][]> = {
  sharp: [
    [{ d: 'M0 0h20v12h-8v8h-12z', color: 'primary' }, { d: 'M12 12h20v20h-20z', color: 'accent' }],
    [{ d: 'M0 0h8v32h-8zM12 12h8v20h-8z', color: 'primary' }, { d: 'M24 22h8v10h-8z', color: 'accent' }],
    [{ d: 'M0 0h15v15h-15zM0 17h15v15h-15zM17 17h15v15h-15z', color: 'primary' }, { d: 'M17 0h15v15h-15z', color: 'accent' }],
  ],
  soft: [
    [{ d: 'M0 32v-16a16 16 0 0 1 16-16v32z', color: 'primary' }, { d: 'M17 16h15a15 15 0 0 1-15 15z', color: 'accent' }],
    [{ d: 'M0 32v-16a16 16 0 0 1 32 0v16h-9v-16a7 7 0 0 0-14 0v16z', color: 'primary' }, { d: circle(16, 27, 5), color: 'accent' }],
    [{ d: 'M0 0h15v15a15 15 0 0 1-15-15zM32 32h-15v-15a15 15 0 0 1 15 15z', color: 'primary' }, { d: 'M17 0h15a15 15 0 0 1-15 15zM15 32h-15a15 15 0 0 1 15-15z', color: 'accent' }],
  ],
  round: [
    [{ d: circle(11, 16, 11), color: 'primary' }, { d: circle(21, 16, 11), color: 'accent' }, { d: 'M16 6.2a11 11 0 0 1 0 19.6a11 11 0 0 1 0-19.6z', color: 'background' }],
    [{ d: [[9, 9], [23, 9], [9, 23], [23, 23]].map(([x, y]) => circle(x!, y!, 9)).join(''), color: 'primary' }, { d: circle(16, 16, 6), color: 'accent' }],
    [{ d: 'M0 19a16 16 0 0 1 32 0z', color: 'primary' }, { d: 'M3 23h26a3 3 0 0 1 0 6h-26a3 3 0 0 1 0-6z', color: 'accent' }],
  ],
}

/** The same name always gets the same mark, and most names a different one. */
export function markFor({ productName, corners }: Direction): Shape[] {
  const sum = [...productName].reduce((total, letter) => (total * 31 + letter.codePointAt(0)!) % 65_521, 7)
  return MARKS[corners][sum % MARKS[corners].length]!
}
