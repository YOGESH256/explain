// When content cannot fit, the error says what would: how many items, or how long the text may be. Both figures are
// found by solving the reduced scene, so each test takes the figure from the message and checks it by compiling.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll, setLayoutHost, LayoutError } from '../src/core/layout.js'
import { iconDataUri } from '../src/core/icons-node.js'
import { skiaMeasurer } from '../src/core/measure-node.js'

const layout = (src: string) => { const d = parseDocument(src); setLayoutHost({ icons: iconDataUri }); return layoutAll(d.scenes, skiaMeasurer, d.meta) }
const fits = (src: string) => { try { layout(src); return true } catch (e) { if (e instanceof LayoutError) return false; throw e } }
const message = (src: string): string => { try { layout(src) } catch (e) { if (e instanceof LayoutError) return e.message; throw e } throw new Error('expected a layout error') }
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join('').trim()

const NAMES = Array.from({ length: 14 }, (_, i) => `An extraordinarily long node label number ${i}`)
const flowSrc = (names: string[]) => `aspect: 9:16\n\nflow: ${names.join(' -> ')}\n`

test('flow: the error keeps the plain hint and adds how many nodes fit', () => {
  const msg = message(flowSrc(NAMES))
  assert.match(msg, /^line 3 \(flow\): content cannot fit on screen even at minimum font size; use fewer nodes or shorter labels/)
  const m = /fits with the first (\d+) of 14 nodes/.exec(msg)
  assert.ok(m, msg)
  const k = Number(m[1])
  assert.ok(fits(flowSrc(NAMES.slice(0, k))), `the first ${k} nodes fit, as the message says`)
  assert.ok(!fits(flowSrc(NAMES.slice(0, k + 1))), `${k + 1} nodes do not, so ${k} is the most`)
})

test('flow: the error says how long the labels may be, and names the longest', () => {
  const msg = message(flowSrc(NAMES))
  const m = /with no text longer than (\d+) characters \(the longest has (\d+): "([^"]+)"\)/.exec(msg)
  assert.ok(m, msg)
  const limit = Number(m[1])
  assert.equal(Number(m[2]), Math.max(...NAMES.map((n) => n.length)))
  assert.ok(NAMES.some((n) => n.startsWith(m[3].replace(/…$/, ''))), 'the quoted text is one of the labels')
  assert.ok(fits(flowSrc(NAMES.map((n) => cut(n, limit)))), `labels cut to ${limit} characters fit, as the message says`)
  assert.ok(!fits(flowSrc(NAMES.map((n) => cut(n, limit + 1)))), `${limit + 1} characters do not`)
})

test('flow: a forced icon is not counted as label text', () => {
  const names = NAMES.map((n) => `@server ${n}`)
  const m = /the longest has (\d+)/.exec(message(flowSrc(names)))
  assert.equal(Number(m![1]), Math.max(...NAMES.map((n) => n.length)))
})

test('quote: the error says how many characters the quote may have', () => {
  const quote = 'word '.repeat(900).trim()
  const msg = message(`quote: ${quote}\n`)
  assert.match(msg, /shorten the quote/)
  const m = /with no text longer than (\d+) characters \(the longest has (\d+)/.exec(msg)
  assert.ok(m, msg)
  assert.equal(Number(m[2]), quote.length)
  assert.ok(fits(`quote: ${cut(quote, Number(m[1]))}\n`))
  assert.doesNotMatch(msg, /fits with the first/, 'a quote has no items to count')
})

test('steps: the error says how many steps fit', () => {
  const steps = Array.from({ length: 30 }, (_, i) => `  - Step ${i} | Something happens in this step and it takes a line to say`).join('\n')
  const src = (n: number) => `steps: Thirty steps\n${steps.split('\n').slice(0, n).join('\n')}\n`
  const msg = message(src(30))
  const m = /fits with the first (\d+) of 30 steps/.exec(msg)
  assert.ok(m, msg)
  assert.ok(fits(src(Number(m[1]))) && !fits(src(Number(m[1]) + 1)))
})

test('zoom: a note too long for any side of the node gets a character limit', () => {
  const note = 'routes every request '.repeat(60).trim()
  const src = (n: string) => `flow: Your app -> NPCI -> Your bank\n\nzoom: NPCI\n  note: ${n}\n`
  const msg = message(src(note))
  assert.match(msg, /^line 3 \(zoom\)/)
  const m = /with no text longer than (\d+) characters/.exec(msg)
  assert.ok(m, msg)
  assert.ok(fits(src(cut(note, Number(m[1])))))
})

test('working out the hint is quick even for a hopeless script', () => {
  const t0 = performance.now()
  message('flow: ' + Array.from({ length: 60 }, (_, i) => `VeryLongServiceName${i}`).join(' -> ') + '\n')
  assert.ok(performance.now() - t0 < 4000, `${Math.round(performance.now() - t0)} ms`)
})

test('the error names the first item to drop, so nobody has to count', () => {
  const m = /fits with the first (\d+) of 14 nodes \(cut from "([^"]+)"\)/.exec(message(flowSrc(NAMES)))
  assert.ok(m, message(flowSrc(NAMES)))
  assert.equal(m[2], 'An extraordinarily long node…'.length < NAMES[Number(m[1])].length ? Array.from(NAMES[Number(m[1])]).slice(0, 28).join('').trim() + '…' : NAMES[Number(m[1])])
  const steps = Array.from({ length: 30 }, (_, i) => `  - Step ${i} | Something happens in this step and it takes a line to say`).join('\n')
  const s = /fits with the first (\d+) of 30 steps \(cut from "Step (\d+)"\)/.exec(message(`steps: Thirty steps\n${steps}\n`))
  assert.ok(s)
  assert.equal(Number(s[2]), Number(s[1]), 'steps are numbered from 0, so the first one dropped carries the count kept')
})
