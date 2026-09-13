import { createRequire } from 'node:module'
// pptxgenjs's ESM build imports jszip with a bare `import` from a non-module package; the CJS build works.
const PptxGenJS: any = createRequire(import.meta.url)('pptxgenjs')
import type { ResolvedScene, Elem } from '../core/types.js'
import { THEMES } from '../core/types.js'

const PX_PER_IN = 192 // 1920 px wide slide = 10 in
const inch = (px: number) => px / PX_PER_IN
const pt = (px: number) => px * 72 / PX_PER_IN
const hex = (c: string) => c.replace('#', '').toUpperCase()
const face = (font: string) => font.split(',')[0].trim().replace(/^"|"$/g, '')

/** Editable PPTX: one slide per scene, text stays text, narration goes to speaker notes. */
export async function renderPptx(scenes: ResolvedScene[], out: string, title: string) {
  const pptx = new PptxGenJS()
  const size = scenes[0]?.size ?? { w: 1920, h: 1080 }
  pptx.defineLayout({ name: 'EXPLAIN', width: inch(size.w), height: inch(size.h) })
  pptx.layout = 'EXPLAIN'
  pptx.title = title
  for (const s of scenes) {
    const slide = pptx.addSlide()
    slide.background = { color: hex((s.palette ?? THEMES[s.theme ?? 'dark']).bg) }
    if (s.say) slide.addNotes(s.say)
    for (const e of s.elems) { if (e.id !== 'bg') addElem(pptx, slide, e) }
  }
  await pptx.writeFile({ fileName: out })
}

function addElem(pptx: any, slide: any, e: Elem) {
  const b = e.box, geo = { x: inch(b.x), y: inch(b.y), w: inch(b.w), h: inch(b.h) }
  switch (e.type) {
    case 'rect': {
      const transparent = e.fill === 'transparent'
      slide.addShape(e.radius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
        ...geo, rectRadius: Math.min(inch(e.radius), geo.w / 2, geo.h / 2),
        fill: transparent ? { color: 'FFFFFF', transparency: 100 } : { color: hex(e.fill) },
        line: e.stroke ? { color: hex(e.stroke), width: 1.5 } : { color: transparent ? 'FFFFFF' : hex(e.fill), width: 0, transparency: transparent ? 100 : 0 },
      })
      break
    }
    case 'text': {
      // Renderers differ slightly in font metrics (Quick Look even ignores wrap="none"); give every text box
      // 12% slack so a line never re-wraps. Centered text widens symmetrically, left-aligned text to the right.
      const slack = geo.w * 0.12, wide = e.align === 'center' ? { ...geo, x: geo.x - slack / 2, w: geo.w + slack } : { ...geo, w: geo.w + slack }
      slide.addText(e.lines.join('\n'), {
        ...wide, fontSize: pt(e.size), fontFace: face(e.font), color: hex(e.color),
        bold: /bold|600|700/.test(e.weight), italic: /italic/.test(e.weight),
        align: e.align, valign: 'top', margin: 0, wrap: false, lineSpacingMultiple: 1.25 * 0.9, fit: 'none',
      })
      break
    }
    case 'image':
      slide.addImage(e.src.startsWith('data:') ? { data: e.src, ...geo } : { path: e.src, ...geo }); break
    case 'number':
      slide.addText(`${e.prefix}${e.value.toLocaleString('en-US', { minimumFractionDigits: e.decimals, maximumFractionDigits: e.decimals })}${e.suffix}`, { ...geo, fontSize: pt(e.size), fontFace: face(e.font), color: hex(e.color), bold: true, align: 'center', valign: 'top', margin: 0 }); break
    case 'path':
      for (let i = 1; i < e.points.length; i++) { const a = e.points[i - 1], b = e.points[i]; slide.addShape(pptx.ShapeType.line, { x: inch(Math.min(a.x, b.x)), y: inch(Math.min(a.y, b.y)), w: inch(Math.abs(b.x - a.x)), h: inch(Math.abs(b.y - a.y)), flipH: b.x < a.x, flipV: b.y < a.y, line: { color: hex(e.color), width: pt(e.width) } }) }
      break
    case 'arc': {
      const deg = (r: number) => (r * 180) / Math.PI
      slide.addShape(pptx.ShapeType.pie, { x: inch(e.cx - e.r), y: inch(e.cy - e.r), w: inch(2 * e.r), h: inch(2 * e.r), fill: { color: hex(e.fill) }, line: { color: hex(e.fill), width: 0 }, angleRange: [deg(e.a0), deg(e.a1)] })
      break
    }
    case 'line':
    case 'arrow': {
      const dx = e.to.x - e.from.x, dy = e.to.y - e.from.y
      slide.addShape(pptx.ShapeType.line, {
        x: inch(Math.min(e.from.x, e.to.x)), y: inch(Math.min(e.from.y, e.to.y)), w: inch(Math.abs(dx)), h: inch(Math.abs(dy)),
        flipH: dx < 0, flipV: dy < 0,
        line: { color: hex(e.color), width: pt(e.type === 'line' ? e.width : 4), endArrowType: e.type === 'arrow' ? 'triangle' : undefined },
      })
      break
    }
  }
}
