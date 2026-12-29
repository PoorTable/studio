import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { setEnv, tempFolder } from '../../boundary/test/helpers.ts'

/** Puts a `git` first on PATH that runs a line of shell once, right before the first command with this word, and is the real one otherwise. */
export function beforeGit(t: TestContext, word: string, line: string): void {
  const real = join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), 'git')
  const bin = join(tempFolder(t), 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'git'), `#!/bin/sh
real='${real}'
[ "$*" = --exec-path ] && echo '${bin}' && exit
case " $* " in *' ${word} '*) mkdir '${bin}/once' 2>/dev/null && { ${line}
} ;; esac
exec "$real" "$@"
`, { mode: 0o755 })
  setEnv(t, { PATH: `${bin}:${process.env.PATH}` })
}
