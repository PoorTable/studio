import assert from 'node:assert/strict'
import { test } from 'node:test'
import { items, score, searches, summary } from './search-set.ts'

test('the search test set is big enough', () => {
  assert.ok(items.length >= 30)
  assert.ok(searches.length >= 40)
  assert.ok(searches.filter((each) => each.want.length === 0).length >= 12)
  const ids = new Set(items.map((item) => item.id))
  for (const { want, also = [] } of searches) for (const id of [...want, ...also]) assert.ok(ids.has(id), id)
})

// The levels sit a little under what the ranking reaches, so that a change that makes it worse fails.
for (const [name, aside, least, mostWrong] of [['tuned on', false, 14, 3], ['kept aside', true, 5, 2]] as const) {
  test(`searches ${name}`, (t) => {
    const result = score(t, searches.filter((each) => Boolean(each.aside) === aside))
    t.diagnostic(summary(name, result))
    if (process.env.SHOW_MISSES) t.diagnostic(result.misses.join('\n'))
    assert.ok(result.found >= least, `found ${result.found}`)
    assert.ok(result.wrong <= mostWrong, `wrong ${result.wrong}`)
    // Nothing that fits has to stay nothing.
    assert.equal(result.rightlyEmpty, result.empty)
  })
}
