import type * as Sqlite from 'node:sqlite'

/** `node:sqlite`, without the notice that some versions of Node print about it. Undefined when this Node has none. */
export function loadSqlite(): typeof Sqlite | undefined {
  const emit = process.emitWarning
  // Loading is synchronous, so nothing else can warn while this stands in.
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (!/SQLite is an experimental feature/.test(String(warning))) Reflect.apply(emit, process, [warning, ...rest])
  }) as typeof process.emitWarning
  try {
    return process.getBuiltinModule('node:sqlite')
  } catch {
    return undefined
  } finally {
    process.emitWarning = emit
  }
}
