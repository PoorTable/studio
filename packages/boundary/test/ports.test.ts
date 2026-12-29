import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { networkInterfaces } from 'node:os'
import { test } from 'node:test'
import { freePort } from '../src/ports.ts'
import { listen } from './helpers.ts'

const hasSecond = Object.values(networkInterfaces()).flat().some((address) => address!.address === '::1')

test('finds a port that nobody uses, on either address', { skip: !hasSecond && 'this computer has no ::1' }, async (t) => {
  const taken = await listen(t, createServer(), 0, '::1')
  for (let i = 0; i < 5; i++) assert.equal(await freePort([taken, 1]), 1) // Nobody runs a server on port 1.
})

test('gives up when every port is taken, and when cancelled', async (t) => {
  const port = await listen(t, createServer())
  await assert.rejects(freePort([port]), /no free port/)
  await assert.rejects(freePort([1], AbortSignal.abort(new Error('enough'))), /enough/)
})

test("only a refusal means that a port is free", { skip: process.platform !== 'darwin' && 'port 0 gives this error only on macOS' }, async () => {
  await assert.rejects(freePort([0]), /no free port/) // The same error as when this computer has no port left to ask from.
})
