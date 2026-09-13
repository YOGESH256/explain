import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { parseDocument } from '../src/core/dsl.js'
import { layoutAll } from '../src/core/layout.js'
import { skiaMeasurer } from '../src/core/measure-node.js'
import { renderPptx } from '../src/targets/pptx.js'
import { renderMarkdown } from '../src/targets/markdown.js'
const JSZip = createRequire(import.meta.url)('jszip')

test('pptx has one slide per scene, editable text and speaker notes', async () => {
  const doc = parseDocument(await readFile('examples/blocks-tour.explain', 'utf8'))
  const scenes = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-')), out = path.join(dir, 'slides.pptx')
  await renderPptx(scenes, out, 'tour')
  const zip = await JSZip.loadAsync(await readFile(out))
  const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
  assert.equal(slides.length, scenes.length)
  const s1 = await zip.file('ppt/slides/slide1.xml').async('string')
  assert.match(s1, /Five more blocks/)
  const notes = Object.keys(zip.files).filter((f) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f))
  assert.equal(notes.length, scenes.length)
  assert.match(await zip.file('ppt/notesSlides/notesSlide1.xml').async('string'), /Five more building blocks/)
  const pres = await zip.file('ppt/presentation.xml').async('string')
  assert.match(pres, /sldSz cx="9144000" cy="5143500"/) // 10in x 5.625in = 16:9
})
test('portrait document produces a portrait deck', async () => {
  const doc = parseDocument(await readFile('examples/aspect/light-portrait.explain', 'utf8'))
  const scenes = layoutAll(doc.scenes, skiaMeasurer, doc.meta)
  const dir = await mkdtemp(path.join(tmpdir(), 'explain-')), out = path.join(dir, 'p.pptx')
  await renderPptx(scenes, out, 'p')
  const zip = await JSZip.loadAsync(await readFile(out))
  assert.match(await zip.file('ppt/presentation.xml').async('string'), /sldSz cx="5143500" cy="9144000"/)
})
test('markdown export covers every block kind with a slide separator', async () => {
  const doc = parseDocument(await readFile('examples/blocks-tour.explain', 'utf8'))
  const md = renderMarkdown(doc, 'tour')
  assert.equal(md.split('\n---\n').length, doc.scenes.length + 1)
  assert.match(md, /```python \{4,5,6\}/); assert.match(md, /\| Structure \| Lookup \|/); assert.match(md, /> Premature optimization/)
})
