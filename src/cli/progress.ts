/** Stage progress for the terminal: rewrites one line on a TTY, prints plain lines otherwise (logs, CI). */
export class Progress {
  private i = -1
  private line = ''
  private t0 = Date.now()
  private stageT0 = Date.now()
  constructor(private stages: string[], private out: NodeJS.WriteStream = process.stderr, private tty = process.stderr.isTTY ?? false) {}

  start(stage: string, detail = '') {
    this.finishLine()
    this.i = this.stages.indexOf(stage)
    this.stageT0 = Date.now()
    this.render(detail)
  }
  update(detail: string) { this.render(detail) }
  done(summary = '') {
    const secs = ((Date.now() - this.stageT0) / 1000).toFixed(1)
    this.render(`${summary}${summary ? '  ' : ''}(${secs}s)`, true)
    this.finishLine(true)
  }
  fail(msg: string) { this.finishLine(); this.out.write(`✗ ${msg}\n`) }
  /** A notice that is not a failure; the current stage keeps running. */
  warn(msg: string) { this.finishLine(); this.out.write(`! ${msg}\n`) }
  total() { return ((Date.now() - this.t0) / 1000).toFixed(1) }

  private label(done = false) { return `${done ? '✓' : '·'} [${this.i + 1}/${this.stages.length}] ${this.stages[this.i].padEnd(10)}` }
  private render(detail: string, done = false) {
    const text = `${this.label(done)} ${detail}`
    if (this.tty) { this.out.write(`\r\x1b[2K${text}`); this.line = text }
    else if (done || !this.line) { this.out.write(text + '\n'); this.line = text }
    else this.line = text
  }
  private finishLine(done = false) { if (this.tty && this.line) { this.out.write('\n'); this.line = '' } else if (!done) this.line = '' }
}

/** Text bar like ▮▮▮▮▯▯▯▯ 48% */
export function bar(frac: number, width = 20) {
  const n = Math.round(Math.max(0, Math.min(1, frac)) * width)
  return '▮'.repeat(n) + '▯'.repeat(width - n) + ' ' + Math.round(frac * 100) + '%'
}

/** Route the renderer's and narrator's free-text log lines into progress updates. */
export function logRouter(p: Progress): (m: string) => void {
  return (m) => {
    let x
    if ((x = m.match(/^frames (\d+)\/(\d+) .*?ETA ([\d.]+)s/))) p.update(`${bar(+x[1] / +x[2])}  ETA ${x[3]}s`)
    else if ((x = m.match(/^narration (\d+): ([\d.]+)s \((.+)\)/))) p.update(`scene ${x[1]} ${x[2]}s  ${x[3]}`)
    else if (/^scene \d+\/\d+/.test(m)) { /* frame bar covers it */ }
    else p.update(m)
  }
}
