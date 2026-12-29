import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refusalList, type Refusal } from '../src/refusals.ts'

test('a job that tries forbidden things without end only fills a short list', () => {
  const heard: Refusal[] = []
  const list = refusalList((refusal) => heard.push(refusal))
  for (let i = 0; i < 20_000; i++) list.add('network', `${i}.example:443`)
  assert.equal(list.all().length, 500)
  assert.equal(heard.length, 500)
  assert.equal(list.all()[0]!.target, '0.example:443')
  const other = refusalList()
  other.add('file', '/'.repeat(100_000))
  assert.equal(other.all()[0]!.target.length, 1000)
})
