export interface Area { x: number; y: number; width: number; height: number }
export type Place = Partial<Pick<Area, 'x' | 'y'>> & Pick<Area, 'width' | 'height'> & { maximized: boolean }

export const USUAL_SIZE = { width: 1360, height: 860 }
export const SMALLEST_SIZE = { width: 940, height: 600 }
/** So much of the window's top has to be on a screen for someone to grab it. */
const TO_GRAB = 80

/** Where the window opens: as it was, as long as it can still be reached. `screens` lists the usual one first. */
export function placeFor(kept: string | null, screens: Area[]): Place {
  const last = read(kept)
  const usual = screens[0]!
  const fit = ({ width, height }: Pick<Area, 'width' | 'height'>) => ({ width: Math.min(width, usual.width), height: Math.min(height, usual.height) })
  if (!last) return { ...fit(USUAL_SIZE), maximized: false }
  const isReachable = screens.some(({ x, y, width, height }) =>
    last.x + last.width >= x + TO_GRAB && last.x <= x + width - TO_GRAB && last.y >= y && last.y <= y + height - TO_GRAB && last.width <= width && last.height <= height)
  return isReachable ? last : { ...fit(last), maximized: last.maximized }
}

function read(kept: string | null): (Area & { maximized: boolean }) | null {
  try {
    const { x, y, width, height, maximized } = JSON.parse(kept ?? '')
    return [x, y, width, height].every(Number.isInteger) ? { x, y, width: Math.max(width, SMALLEST_SIZE.width), height: Math.max(height, SMALLEST_SIZE.height), maximized: maximized === true } : null
  } catch {
    return null
  }
}
