import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'
import { STARTER } from '../src/starter.ts'

/** The headers that a project's website sends when it's built with these variables. */
function headersWith(env: Record<string, string>): Map<string, string> {
  const script = `const { default: config } = await import('./next.config.ts'); console.log(JSON.stringify((await config.headers())[0].headers))`
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: join(STARTER), encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })
  return new Map((JSON.parse(output) as { key: string; value: string }[]).map(({ key, value }) => [key, value]))
}

test('only pages on this computer can frame a preview, and nobody can frame the real site', () => {
  const policy = (env: Record<string, string>) => headersWith(env).get('Content-Security-Policy')!
  assert.match(policy({ STUDIO_PREVIEW: '1' }), /frame-ancestors http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\*$/)
  const elsewhere: Record<string, string>[] = [{}, { NODE_ENV: 'development' }, { NODE_ENV: 'production' }, { STUDIO_PREVIEW: '' }]
  for (const env of elsewhere) assert.match(policy(env), /frame-ancestors 'none'$/)
  assert.ok(!headersWith({ STUDIO_PREVIEW: '1' }).has('X-Frame-Options'))
})

test('pages load from their own server only, and scripts from text only while developing', () => {
  const policy = headersWith({ NODE_ENV: 'production' }).get('Content-Security-Policy')!
  assert.match(policy, /default-src 'self'/)
  assert.doesNotMatch(policy, /https?:|unsafe-eval|\*/)
  assert.match(headersWith({ NODE_ENV: 'development' }).get('Content-Security-Policy')!, /'unsafe-eval'/)
})
