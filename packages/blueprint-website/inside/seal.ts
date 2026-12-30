// Results go to Studio in a file that is signed with a key. Whoever reports takes the key away before
// any generated code starts, so that code can't write or change a result by itself.
import { createHmac } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const folder = process.env.STUDIO_RESULT ?? ''

export function takeKey(): string {
  const key = readFileSync(join(folder, 'key'), 'utf8')
  rmSync(join(folder, 'key'))
  return key
}

export function save(key: string, result: unknown): void {
  const text = JSON.stringify(result)
  writeFileSync(join(folder, 'result'), `${createHmac('sha256', key).update(text).digest('hex')}\n${text}`)
}
