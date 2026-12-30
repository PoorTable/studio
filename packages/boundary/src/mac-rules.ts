// macOS rules of Studio's own, for what the sandbox package can't allow, or not without allowing much more.

const NETWORK_RULES = '; Network\n'

/** Adds rules to a command. The package's come after them, and the last rule that fits decides. */
export function addRules(command: string, rules: string[]): string {
  const parts = command.split(NETWORK_RULES)
  if (parts.length !== 2) throw new Error('The sandbox package writes its rules differently now, so Studio can\'t add to them.')
  return parts.join(NETWORK_RULES + rules.map((rule) => `${rule}\n`).join(''))
}

/** Lets the job run a server on this port, and connect to it. */
export function allowServer(command: string, port: number): string {
  return addRules(command, [
    `(allow network-bind (local tcp "localhost:${port}"))`,
    `(allow network-inbound (local tcp "localhost:${port}"))`,
    `(allow network-outbound (remote tcp "localhost:${port}"))`,
  ])
}

/**
 * Lets the job run Chromium. The browser hands its child processes their ports under this name, and
 * stops at once without it. Other names stay closed. A real browser only answers processes that it
 * started, but two jobs with this rule could agree on such a name and talk to each other.
 */
export function allowBrowser(command: string): string {
  return addRules(command, ['(allow mach-register mach-lookup (global-name-prefix "org.chromium.Chromium.MachPortRendezvousServer."))'])
}
