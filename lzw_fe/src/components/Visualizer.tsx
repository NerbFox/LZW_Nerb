import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipForward } from 'lucide-react'
import { byteLabel, bytesLabel, traceEncode, type TraceStep } from '../lzw/core'
import { Card, IconButton } from './ui'

export const VISUALIZER_LIMIT = 300

const PSEUDO = [
  'w = first byte',
  'for each next byte c:',
  '  if w + c is in the dictionary:',
  '    w = w + c',
  '  else:',
  '    output code(w)',
  '    add w + c to the dictionary',
  '    w = c',
  'output code(w)',
]

function activeLines(s: TraceStep | undefined): number[] {
  if (!s) return [0]
  if (s.c === null) return [8]
  return s.found ? [2, 3] : [4, 5, 6, 7]
}

function describe(s: TraceStep): string {
  const w = `"${bytesLabel(s.w)}"`
  if (s.c === null) return `End of input: output the code for ${w} (${s.emit}).`
  const wc = `"${bytesLabel([...s.w, s.c])}"`
  if (s.found) return `${wc} is already in the dictionary, so keep growing the current string.`
  const add = s.added ? ` Add ${wc} as code ${s.added.code}.` : ' The dictionary is full, so nothing is added.'
  return `${wc} is new. Output the code for ${w} (${s.emit}).${add} Start again from "${byteLabel(s.c)}".`
}

export function Visualizer({ bytes, maxBits }: { bytes: Uint8Array; maxBits: number }) {
  const steps = useMemo(() => traceEncode(bytes, maxBits), [bytes, maxBits])
  const [pos, setPos] = useState(0) // number of steps applied
  const [playRequested, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(3)
  const dictRef = useRef<HTMLDivElement>(null)
  // The parent remounts this component (key) when the input changes, so state starts fresh.
  const playing = playRequested && pos < steps.length

  useEffect(() => {
    if (!playing) return
    const t = setTimeout(() => setPos((p) => p + 1), [900, 600, 380, 200, 80][speed - 1])
    return () => clearTimeout(t)
  }, [playing, pos, speed])

  const done = steps.slice(0, pos)
  const current = steps[pos - 1]
  const emitted = done.filter((s) => s.emit !== null).map((s) => s.emit as number)
  const added = done.filter((s) => s.added).map((s) => s.added!)

  useEffect(() => {
    const el = dictRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [added.length])

  if (bytes.length === 0) return null

  // highlight in the input tape: current string w and next byte c
  const wStart = current ? current.index - current.w.length : -1
  const lines = activeLines(current)

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Step-by-step</h2>
          <p className="text-sm text-muted">Watch how the dictionary is built while compressing.</p>
        </div>
        <div
          className="flex items-center gap-1"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setPos((p) => Math.min(steps.length, p + 1))
            if (e.key === 'ArrowLeft') setPos((p) => Math.max(0, p - 1))
          }}
        >
          <IconButton label="Restart" onClick={() => { setPos(0); setPlaying(false) }} disabled={pos === 0}>
            <RotateCcw className="size-4" />
          </IconButton>
          <IconButton label="Previous step" onClick={() => setPos((p) => Math.max(0, p - 1))} disabled={pos === 0}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <button
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (pos >= steps.length) setPos(0)
              setPlaying((p) => !p)
            }}
            className="inline-flex size-9 items-center justify-center rounded-full bg-accent text-on-accent shadow-sm transition hover:brightness-110"
          >
            {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
          </button>
          <IconButton label="Next step" onClick={() => setPos((p) => Math.min(steps.length, p + 1))} disabled={pos >= steps.length}>
            <ChevronRight className="size-4" />
          </IconButton>
          <IconButton label="Jump to end" onClick={() => { setPos(steps.length); setPlaying(false) }} disabled={pos >= steps.length}>
            <SkipForward className="size-4" />
          </IconButton>
          <label className="ml-2 hidden items-center gap-2 text-xs text-muted sm:flex">
            Speed
            <input type="range" min={1} max={5} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-20 accent-[var(--accent)]" />
          </label>
        </div>
      </div>

      {/* progress */}
      <div className="mt-4 flex items-center gap-3 text-xs text-muted">
        <span className="font-mono tabular-nums">
          Step {pos} / {steps.length}
        </span>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${(pos / steps.length) * 100}%` }} />
        </div>
      </div>

      {/* input tape */}
      <div className="mt-4 flex flex-wrap gap-1" aria-label="Input bytes">
        {Array.from(bytes, (b, i) => {
          const inW = current && i >= wStart && i < current.index
          const isC = current && current.c !== null && i === current.index
          const doneByte = current ? i < wStart : false
          return (
            <span
              key={i}
              className={`grid h-8 min-w-7 place-items-center rounded-md border px-1 font-mono text-sm transition ${
                inW
                  ? 'border-accent bg-accent-soft text-accent-text'
                  : isC
                    ? 'border-dashed border-accent text-fg'
                    : doneByte
                      ? 'border-transparent bg-surface-2 text-faint'
                      : 'border-line text-muted'
              }`}
            >
              {byteLabel(b)}
            </span>
          )
        })}
      </div>

      <p className="mt-3 min-h-10 rounded-lg bg-surface-2 px-3 py-2 text-sm" aria-live="polite">
        {current ? describe(current) : 'Press play or the right arrow key to start. The dictionary already holds all 256 single bytes (codes 0-255).'}
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_1.1fr]">
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-faint">Algorithm</h3>
          <pre className="overflow-x-auto rounded-lg border border-line bg-surface-2 p-2 font-mono text-xs leading-6">
            {PSEUDO.map((l, i) => (
              <div key={i} className={`rounded px-1.5 transition ${lines.includes(i) && pos > 0 ? 'bg-accent-soft text-accent-text' : 'text-muted'}`}>
                {l}
              </div>
            ))}
          </pre>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-faint">Output codes ({emitted.length})</h3>
          <div className="flex max-h-56 flex-wrap content-start gap-1 overflow-y-auto">
            {emitted.length === 0 && <span className="text-sm text-faint">-</span>}
            {emitted.map((c, i) => (
              <span
                key={i}
                className={`animate-pop rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                  c > 255 ? 'bg-accent-soft text-accent-text' : 'bg-surface-2 text-fg'
                }`}
                title={c > 255 ? 'dictionary entry' : 'single byte'}
              >
                {c}
              </span>
            ))}
          </div>
        </div>
        <div>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-faint">New dictionary entries ({added.length})</h3>
          <div ref={dictRef} className="max-h-56 overflow-y-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <tbody>
                {added.length === 0 && (
                  <tr>
                    <td className="px-3 py-2 text-faint">-</td>
                  </tr>
                )}
                {added.map((a, i) => (
                  <tr key={a.code} className={`border-b border-line last:border-0 ${i === added.length - 1 && current?.added ? 'bg-accent-soft' : ''}`}>
                    <td className="w-16 px-3 py-1.5 font-mono text-xs tabular-nums text-muted">{a.code}</td>
                    <td className="break-all px-3 py-1.5 font-mono text-xs">{bytesLabel(a.bytes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Card>
  )
}
