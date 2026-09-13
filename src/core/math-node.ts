// TeX → SVG data URI through MathJax (Apache-2.0), rendered by skia/browser like any image. Node only.
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js'

let doc: ReturnType<typeof mathjax.document> | undefined, adaptor: ReturnType<typeof liteAdaptor> | undefined
function init() {
  if (doc) return
  adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor)
  // fontCache 'none' inlines glyph paths: skia does not follow <use> links.
  doc = mathjax.document('', { InputJax: new TeX({ packages: AllPackages }), OutputJax: new SVG({ fontCache: 'none' }) })
}

/** Render TeX. Returns undefined when MathJax reports an error (caller falls back to plain text). */
export function texToSvg(tex: string, color: string): { src: string; aspect: number } | undefined {
  init()
  const node = doc!.convert(tex, { display: true })
  let svg = adaptor!.innerHTML(node)
  if (/data-mjx-error|merror/.test(svg)) return undefined
  const vb = svg.match(/viewBox="([^"]+)"/)?.[1].split(' ').map(Number)
  if (!vb || vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return undefined
  svg = svg.replace(/^<svg[^>]*>/, (tag) => tag.replace(/ width="[^"]*"/, ` width="${vb[2] / 10}"`).replace(/ height="[^"]*"/, ` height="${vb[3] / 10}"`).replace(/ style="[^"]*"/, ''))
    .replace(/currentColor/g, color)
  return { src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, aspect: vb[2] / vb[3] }
}
