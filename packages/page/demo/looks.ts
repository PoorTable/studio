import type { Direction, Look, LookChange } from '@studio/project'

type Colors = Direction['colors']

/** The colors that matter, and sensible ones for the rest. */
function colors(background: string, surface: string, text: string, muted: string, primary: string, onPrimary: string, accent: string, onAccent: string): Colors {
  return { background, surface, text, 'text-muted': muted, border: surface, primary, 'on-primary': onPrimary, accent, 'on-accent': onAccent, danger: '#a01010', 'on-danger': '#ffffff', success: '#1c6b34', focus: text }
}

const habit = (look: Pick<Direction, 'name' | 'idea' | 'colors' | 'corners'>, font: string): Direction => ({ ...look, productName: 'Twosome', voice: ['Warm', 'short', 'never nags'], fonts: { heading: font, body: font }, density: 'normal' })
const choir = (look: Pick<Direction, 'name' | 'idea' | 'colors' | 'corners'>, font: string): Direction => ({ ...look, productName: 'Choir rota', voice: ['Friendly', 'to the point'], fonts: { heading: font, body: font }, density: 'normal' })

export const HABIT_LOOKS: Direction[] = [
  habit({ name: 'Kitchen wall', idea: 'Bright and chunky, like a chart on the fridge', corners: 'soft', colors: colors('#ffd84d', '#fff3c2', '#2b1608', '#5b3a1e', '#c8321f', '#ffffff', '#1d4f9c', '#ffffff') }, 'Nunito'),
  habit({ name: 'Night in', idea: 'Dim and calm, for ticking off from the sofa', corners: 'round', colors: colors('#2a1833', '#45304f', '#fbeff4', '#d6c3d3', '#ff9a8b', '#2a1833', '#9fd8d0', '#2a1833') }, 'Outfit'),
  habit({ name: 'Squared paper', idea: 'Plain and precise, like a kept notebook', corners: 'sharp', colors: colors('#ffffff', '#e6efe9', '#11301f', '#45604f', '#0c6b43', '#ffffff', '#e58a00', '#11301f') }, 'DM Mono'),
]

export const CHOIR_LOOKS: Direction[] = [
  choir({ name: 'Evening concert', idea: 'Deep and warm, like the hall before it starts', corners: 'round', colors: colors('#3f2150', '#573a68', '#fdeee8', '#dcc3d6', '#ffb59c', '#3f2150', '#f4d58d', '#3f2150') }, 'Fraunces'),
  choir({ name: 'Song book', idea: 'Cream paper and dark green cloth', corners: 'soft', colors: colors('#f6efdf', '#e9dfc6', '#23301f', '#5a6350', '#2c5b3f', '#ffffff', '#b4492d', '#ffffff') }, 'Lora'),
  choir({ name: 'Rehearsal room', idea: 'Light, quick and easy to read from the back row', corners: 'sharp', colors: colors('#e9f1fb', '#ffffff', '#10233f', '#44566f', '#1746a2', '#ffffff', '#ffc93c', '#10233f') }, 'Outfit'),
]

/** As if Studio had moved two colors so that their text can be read. */
export const CHOIR_CHANGES: LookChange[] = [
  { direction: 1, color: 'text-muted', from: '#8d9683', to: '#5a6350' },
  { direction: 1, color: 'on-accent', from: '#f3b8a8', to: '#ffffff' },
  { direction: 2, color: 'on-primary', from: '#8fb0ee', to: '#ffffff' },
]

export const PLOT_LOOK: Direction = {
  name: 'Allotment', idea: 'Earth and leaves, with room to write', productName: 'Plot diary', voice: ['Calm', 'practical'],
  colors: colors('#cfe6b4', '#e4f1d4', '#17301a', '#3d5a3d', '#2f6b34', '#ffffff', '#e2762b', '#17301a'), fonts: { heading: 'Nunito', body: 'Nunito' }, corners: 'soft', density: 'normal',
}

export const lookOf = (directions: Direction[]): Look => ({
  directions: directions.length > 1 ? directions : [directions[0]!, HABIT_LOOKS[2]!],
  screen: [{ part: 'header', links: ['This week'] }, { part: 'text', title: 'Week', text: 'The week, side by side.' }],
})
