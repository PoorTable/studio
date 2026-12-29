import type { Direction } from '@studio/project'

/** How a new project looks until the user has approved a direction. */
export const plainLook = (productName: string): Direction => ({
  name: 'Plain',
  idea: 'Black on white, until a look is chosen.',
  productName,
  voice: ['Plain and friendly.'],
  colors: {
    background: '#ffffff', surface: '#f3f3f0', text: '#1b1b1a', 'text-muted': '#5a5a55', border: '#d4d4ce',
    primary: '#1b1b1a', 'on-primary': '#ffffff', accent: '#ffd84d', 'on-accent': '#1b1b1a',
    danger: '#b3261e', 'on-danger': '#ffffff', success: '#1e6b3a', focus: '#1f5fd0',
  },
  fonts: { heading: 'Instrument Sans', body: 'Instrument Sans' },
  corners: 'soft',
  density: 'normal',
})
