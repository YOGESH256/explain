import { test } from 'node:test'
import assert from 'node:assert/strict'
import { THEMES, STYLES, type Theme } from '../src/core/types.js'
import { ROLES } from '../src/core/fonts.js'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { FontLibrary } from 'skia-canvas'

const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

test('every palette meets WCAG AA: text on bg >= 7, muted on bg >= 4.5, accent on bg >= 3', () => {
  for (const [name, t] of Object.entries({ ...THEMES, ...STYLES }) as [string, Theme][]) {
    assert.ok(contrast(t.text, t.bg) >= 7, `${name}: text/bg ${contrast(t.text, t.bg).toFixed(1)}`)
    assert.ok(contrast(t.muted, t.bg) >= 4.5, `${name}: muted/bg ${contrast(t.muted, t.bg).toFixed(1)}`)
    assert.ok(contrast(t.accent, t.bg) >= 3, `${name}: accent/bg ${contrast(t.accent, t.bg).toFixed(1)}`)
    assert.ok(contrast(t.accent2, t.bg) >= 3, `${name}: accent2/bg ${contrast(t.accent2, t.bg).toFixed(1)}`)
    assert.ok(contrast(t.text, t.card) >= 7, `${name}: text/card`)
  }
})

test('bundled fonts are registered and used by the roles', () => {
  for (const f of ['Inter', 'Fraunces', 'JetBrains Mono']) assert.ok(FontLibrary.has(f), f)
  const scenes = layoutAll(parseDocument('title: Hello\n  sub: world\nlist: L\n  - a\ncode: c\n  - x = 1\n').scenes, skiaMeasurer)
  const font = (id: string) => scenes.flatMap((s) => s.elems).find((e) => e.id === id)!
  assert.match((font('title') as any).font, /^Fraunces/); assert.match((font('item0') as any).font, /^Inter/); assert.match((font('ln0') as any).font, /JetBrains Mono/)
  assert.ok((font('title') as any).tracking < 0, 'display is tracked tight'); assert.equal((font('title') as any).enterDur, 0.8, 'headlines settle slower')
})

test('type scale is monotonic and roles keep a readable minimum', () => {
  const order = ['display', 'headline', 'title', 'strong', 'subtitle', 'body', 'mono', 'caption', 'label'] as const
  for (let i = 1; i < order.length; i++) assert.ok(ROLES[order[i - 1]].pref >= ROLES[order[i]].pref, `${order[i - 1]} >= ${order[i]}`)
  for (const r of Object.values(ROLES)) assert.ok(r.min >= 13 && r.min <= r.pref)
})

test('editorial composition left-anchors display blocks; centered keeps symmetry', () => {
  const ed = layoutAll(parseDocument('title: Hello\nnumber: 42 things\n  label: l\n').scenes, skiaMeasurer, { theme: 'dark', aspect: '16:9' })
  const t = ed[0].elems.find((e) => e.id === 'title')!, n = ed[1].elems.find((e) => e.id === 'num')!
  assert.ok(Math.abs(t.box.x - 96) < 1 && Math.abs(n.box.x - 96) < 1, 'left margin')
  assert.ok(ed[0].elems.some((e) => e.id === 'title-rule'), 'accent rule above the title')
  const ce = layoutAll(parseDocument('title: Hello\n').scenes, skiaMeasurer, { theme: 'dark', aspect: '16:9', composition: 'centered' })
  const tc = ce[0].elems.find((e) => e.id === 'title')!
  assert.ok(Math.abs(tc.box.x + tc.box.w / 2 - 960) < 1, 'centred')
})

test('accent header recolours the palette; named accents keep contrast on both themes', async () => {
  const { ACCENTS, withAccent } = await import('../src/core/types.js')
  for (const [name, a] of Object.entries(ACCENTS)) {
    for (const [theme, dark] of [['dark', true], ['light', false]] as const) {
      const t = withAccent(THEMES[theme], name, dark)
      assert.ok(contrast(t.accent, t.bg) >= 3, `${name}/${theme}: accent ${contrast(t.accent, t.bg).toFixed(1)}`)
      assert.ok(contrast(t.accent2, t.bg) >= 3, `${name}/${theme}: accent2 ${contrast(t.accent2, t.bg).toFixed(1)}`)
      assert.ok(contrast(t.text, t.accentSoft) >= 4.5, `${name}/${theme}: text on soft ${contrast(t.text, t.accentSoft).toFixed(1)}`)
      void a
    }
  }
  const d = parseDocument('accent: teal\ntitle: x\n')
  const [s] = layoutAll(d.scenes, skiaMeasurer, d.meta)
  assert.equal(s.palette?.accent, '#3ed6c4')
  assert.throws(() => parseDocument('accent: purple\ntitle: x\n'))
})
