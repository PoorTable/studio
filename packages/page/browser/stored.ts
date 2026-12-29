// What the browser keeps for this address, also after a reload. It's for this address only, and shared by its tabs.

export function read<T>(name: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null') as T | null
  } catch {
    return null
  }
}

/** False when the browser doesn't keep anything, such as when it's full or not allowed to. */
export function write(name: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(name)
    else localStorage.setItem(name, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
