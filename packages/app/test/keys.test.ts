import { MODELS } from '@studio/agents'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { tempFolder } from '../../boundary/test/helpers.ts'
import { keyOf } from '../src/calls.ts'
import { KEY_MODELS } from '../src/channel.ts'
import { NOT_A_KEY, openKeys, type Vault } from '../src/keys.ts'

const KEY = 'sk-made-up-0123456789'
/** Instead of the system's key store. It turns the text around, and can be shut. */
const vault = () => {
  const own = { isOpen: true, asked: 0 }
  const turn = (text: string) => [...text].reverse().join('')
  const lock: Vault['lock'] = async (text) => (own.asked++, own.isOpen ? Buffer.from(turn(text)) : null)
  const unlock: Vault['unlock'] = async (locked) => {
    own.asked++
    if (!own.isOpen) throw new Error('shut')
    return turn(locked.toString())
  }
  return Object.assign(own, { lock, unlock })
}

test('knows the models that take a key', () => {
  assert.deepEqual(KEY_MODELS, Object.values(MODELS).filter(({ suggestedEnv }) => suggestedEnv).map(({ id }) => id))
})

test('a key is in the file only encrypted, for this user alone, and is there after the next start', async (t) => {
  const folder = tempFolder(t)
  const file = join(folder, 'keys.json')
  const keys = openKeys(file, vault())
  await keys.open()
  assert.equal(await keys.save('claude', ` ${KEY}\n`), null)
  assert.deepEqual(keys.all(), { claude: { key: KEY, state: 'saved' } })
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(folder), ['keys.json'])
  assert.doesNotMatch(readFileSync(file, 'utf8'), new RegExp(KEY))

  const later = openKeys(file, vault())
  await later.open()
  assert.deepEqual(later.all(), { claude: { key: KEY, state: 'saved' } })
  later.remove('claude')
  assert.deepEqual([later.all(), existsSync(file)], [{}, false])
})

test('without a safe place, it\'s kept only until Studio quits, and an older one goes', async (t) => {
  const file = join(tempFolder(t), 'keys.json')
  const own = vault()
  const keys = openKeys(file, own)
  await keys.save('claude', KEY)
  own.isOpen = false
  await keys.save('claude', `${KEY}-new`)
  assert.deepEqual(keys.all(), { claude: { key: `${KEY}-new`, state: 'until-quit' } })
  assert.ok(!existsSync(file))
})

test('a key that the system doesn\'t open now stays for later', async (t) => {
  const file = join(tempFolder(t), 'keys.json')
  const own = vault()
  await openKeys(file, own).save('deepseek', KEY)
  own.isOpen = false
  const shut = openKeys(file, own)
  await shut.open()
  assert.deepEqual(shut.all(), { deepseek: { key: null, state: 'locked' } })
  own.isOpen = true
  const open = openKeys(file, own)
  await open.open()
  assert.equal(open.all().deepseek!.key, KEY)
})

test('the system isn\'t asked before there is a key, and a damaged file is no key', async (t) => {
  const file = join(tempFolder(t), 'keys.json')
  const own = vault()
  await openKeys(file, own).open()
  for (const text of ['', '[]', 'null', '{"other":"eA=="}', '{"claude":7}']) {
    writeFileSync(file, text)
    const keys = openKeys(file, own)
    await keys.open()
    assert.deepEqual(keys.all(), {}, text)
  }
  assert.equal(own.asked, 0)
})

test('what isn\'t a key is refused without being repeated, and the one before stays', async (t) => {
  const keys = openKeys(join(tempFolder(t), 'keys.json'), vault())
  await keys.save('claude', KEY)
  for (const wrong of ['', 'short', `${KEY} and more`, 'ANTHROPIC_API_KEY=\n', 'x'.repeat(1001), 'schlüssel-0123456789']) assert.equal(await keys.save('claude', wrong), NOT_A_KEY)
  assert.equal(keys.all().claude!.key, KEY)
})

test('a call about a key names a model, and brings a key only to save it', () => {
  assert.deepEqual(keyOf('save-key', ['claude', KEY]), { model: 'claude', key: KEY })
  assert.deepEqual(keyOf('remove-key', ['claude']), { model: 'claude', key: null })
  for (const given of [[], ['claude'], ['local', KEY], ['__proto__', KEY], ['claude', { key: KEY }], ['claude', KEY, 'more'], ['claude', 'x'.repeat(10_001)]]) assert.equal(keyOf('save-key', given), null)
  for (const given of [[], ['other'], ['claude', KEY], [['claude']]]) assert.equal(keyOf('remove-key', given), null)
})
