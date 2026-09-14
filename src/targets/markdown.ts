import type { Document, Scene } from '../core/types.js'

/** Slidev/Marp-style Markdown: one slide per scene separated by `---`, narration as presenter notes. */
export function renderMarkdown(doc: Document, title: string): string {
  const out: string[] = [`---\ntheme: ${doc.meta.theme === 'light' ? 'default' : 'seriph'}\ntitle: ${title}\n---\n`]
  for (const s of doc.scenes) out.push(slide(s), s.say ? `<!--\n${s.say}\n-->\n` : '', '---\n')
  return out.join('\n').replace(/\n---\n$/, '\n')
}

function slide(s: Scene): string {
  const esc = (t: string) => t.replace(/\|/g, '\\|')
  switch (s.kind) {
    case 'title': return `# ${s.text}\n${s.sub ? `\n${s.sub}\n` : ''}`
    case 'flow': return `${s.title ? `## ${s.title}\n\n` : ''}\`\`\`mermaid\nflowchart LR\n${s.nodes.map((n, i) => `  n${i}["${n}"]`).join('\n')}\n${s.nodes.slice(1).map((_, i) => `  n${i} --> n${i + 1}`).join('\n')}\n\`\`\`\n`
    case 'zoom': return `## ${s.target}\n${s.note ? `\n${s.note}\n` : ''}`
    case 'compare': return `## ${esc(s.left)} vs ${esc(s.right)}\n\n| ${esc(s.left)} | ${esc(s.right)} |\n|---|---|\n${s.rows.map(([a, b]) => `| ${esc(a)} | ${esc(b)} |`).join('\n')}\n`
    case 'callout': return `${s.title ? `## ${s.title}\n\n` : ''}> ${s.text}\n`
    case 'list': return `## ${s.title}\n\n${s.items.map((i) => `- ${i}`).join('\n')}\n`
    case 'equation': return `## ${s.expr}\n${s.caption ? `\n${s.caption}\n` : ''}`
    case 'timeline': return `${s.title ? `## ${s.title}\n\n` : ''}${s.events.map((e) => `- **${e.when}** ${e.label}`).join('\n')}\n`
    case 'steps': return `${s.title ? `## ${s.title}\n\n` : ''}${s.items.map((it, i) => `${i + 1}. **${it.title}**${it.body ? ` — ${it.body}` : ''}`).join('\n')}\n`
    case 'grid': return `${s.title ? `## ${s.title}\n\n` : ''}${s.cards.map((c) => `- **${c.title}**${c.body ? ` — ${c.body}` : ''}`).join('\n')}\n`
    case 'code': return `${s.title ? `## ${s.title}\n\n` : ''}\`\`\`${s.lang ?? ''}${s.highlight.length ? ` {${s.highlight.join(',')}}` : ''}\n${s.lines.join('\n')}\n\`\`\`\n`
    case 'table': return `${s.title ? `## ${s.title}\n\n` : ''}| ${s.header.map(esc).join(' | ')} |\n|${s.header.map(() => '---').join('|')}|\n${s.rows.map((r) => `| ${r.map(esc).join(' | ')} |`).join('\n')}\n`
    case 'quote': return `> ${s.text}\n${s.by ? `>\n> — ${s.by}\n` : ''}`
    case 'image': return `${s.title ? `## ${s.title}\n\n` : ''}![${s.caption ?? ''}](${s.src})\n${s.caption ? `\n*${s.caption}*\n` : ''}`
    case 'chart': return `${s.title ? `## ${s.title}\n\n` : ''}| ${s.data.map((d) => esc(d.label)).join(' | ')} |\n|${s.data.map(() => '---').join('|')}|\n| ${s.data.map((d) => d.value).join(' | ')} |\n`
    case 'number': return `# ${s.prefix ?? ''}${s.value}${s.suffix ? ' ' + s.suffix : ''}\n${s.label ? `\n${s.label}\n` : ''}`
    case 'beat': return `# ${s.text}\n`
    case 'slate': return `**${s.text.toUpperCase()}**\n${s.sub ? `\n${s.sub}\n` : ''}`
    case 'reveal': return `## ${s.text}\n${s.sub ? `\n${s.sub}\n` : ''}`
    case 'dialogue': return `${s.title ? `## ${s.title}\n\n` : ''}${s.lines.map((l) => `**${l.speaker}:** ${l.text}`).join('\n\n')}\n`
    case 'tree': return `${s.title ? `## ${s.title}\n\n` : ''}${s.nodes.map((n) => `${'  '.repeat(n.depth)}- ${n.label}`).join('\n')}\n`
    case 'cells': return `${s.title ? `## ${s.title}\n\n` : ''}| ${s.values.map(esc).join(' | ')} |\n|${s.values.map(() => '---').join('|')}|\n`
  }
}
