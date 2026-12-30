import { pathOutside } from './programs.ts'

/** Which repository a command is about. Always named, so that Git never looks for one itself. */
export interface GitPlace {
  /** The project's folder. No program in it ever runs. */
  outside: string
  /** Missing only where there is no repository yet. */
  gitDir?: string
  workTree?: string
}

// Stronger than whatever a repository's own settings say.
const SETTINGS = {
  'core.hooksPath': '/dev/null', 'core.fsmonitor': 'false', 'core.pager': 'cat', 'core.attributesFile': '/dev/null', 'core.excludesFile': '/dev/null',
  'core.autocrlf': 'false', 'core.protectHFS': 'true', 'core.protectNTFS': 'true', 'core.quotePath': 'false', 'core.precomposeUnicode': 'true',
  'commit.gpgSign': 'false', 'log.showSignature': 'false', 'gc.auto': '0', 'maintenance.auto': 'false', 'submodule.recurse': 'false',
  'fetch.recurseSubmodules': 'false', 'credential.helper': '', 'advice.detachedHead': 'false', 'protocol.version': '2', 'safe.bareRepository': 'explicit',
}

// Newer versions of Git also start hooks that the settings name, and `core.hooksPath` doesn't stop those. Older ones ignore this.
const EVENTS = [
  'applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit',
  'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive', 'post-update',
  'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'post-index-change',
]
const NO_HOOKS = Object.fromEntries(EVENTS.map((event) => [`hook.${event}.enabled`, 'false']))

/**
 * How Studio starts Git, everywhere. A project may be downloaded, and its `.git/config` can name programs. None
 * of them may start, and nothing of the computer's or the user's own settings counts. Two things are left to the
 * caller: `--no-ext-diff --no-textconv` for anything that shows a difference, and the filters of a repository
 * that isn't Studio's own, for commands that read or write its files.
 */
export function gitCommand(place: GitPlace, { settings = {}, mayCopy = false }: { settings?: Record<string, string>; /** Reads another repository on this computer. */ mayCopy?: boolean } = {}): { args: string[]; env: Record<string, string> } {
  const own = ['HOME', 'TMPDIR', 'DEVELOPER_DIR'].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))
  return {
    args: [
      '--no-pager', ...Object.entries({ ...SETTINGS, ...NO_HOOKS, ...settings }).flatMap(([name, value]) => ['-c', `${name}=${value}`]),
      ...(place.gitDir ? [`--git-dir=${place.gitDir}`] : []), ...(place.workTree ? [`--work-tree=${place.workTree}`] : []),
    ],
    env: {
      ...Object.fromEntries(own), PATH: pathOutside(place.outside), LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_GLOBAL: '/dev/null', GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0',
      // Git fetches what a partial clone lacks with a program that the project names. Older versions know only the second of these.
      GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: mayCopy ? 'file' : 'none',
    },
  }
}
