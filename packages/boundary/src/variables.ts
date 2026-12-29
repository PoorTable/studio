/** So that no variable of the caller means anything to what runs before the limits apply. */
const WRAPPED = 'STUDIO_ENV_'

/**
 * Gives a command its variables only once it's inside the limits. Before that, some of them could
 * start a program that a job planted, such as PATH and BASH_ENV. Only the names are in the command,
 * because everyone on this computer can read that.
 */
export function withVariables(command: string[], env: Record<string, string>): { command: string[]; wrapped: Record<string, string> } {
  const names = Object.keys(env)
  if (names.length === 0) return { command, wrapped: {} }
  for (const name of names) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`${name} is no name for a variable.`)
  }
  const lines = names.map((name) => `export ${name}="$${WRAPPED}${name}"; unset ${WRAPPED}${name}`)
  return {
    command: ['/bin/sh', '-c', [...lines, 'exec "$@"'].join('\n'), 'sh', ...command],
    wrapped: Object.fromEntries(names.map((name) => [WRAPPED + name, env[name]!])),
  }
}
