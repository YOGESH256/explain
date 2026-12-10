// The measurement in tests/p-proof.ts, at a size that fits the suite: no random script may give a broken frame or a crash.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { proof } from './p-proof.js'

test('150 random scripts over every scene kind: compiled or refused, never a broken frame or a crash', () => {
  const r = proof(150, 20261210)
  assert.equal(r.brokenFrames, 0, r.failures.join('\n----\n'))
  assert.equal(r.crashes, 0, r.failures.join('\n----\n'))
  assert.equal(r.rejectedByParser, 0, r.failures.join('\n----\n'))
  assert.ok(r.compiled > 100 && r.refused > 0, `the sample must hold both outcomes: ${r.compiled} compiled, ${r.refused} refused`)
  assert.ok(r.frames > 10000, `${r.frames} frames checked`)
})
