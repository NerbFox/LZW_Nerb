import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  Bookmark,
  FileUp,
  History as HistoryIcon,
  Monitor,
  Moon,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import {
  bytesToText,
  codeWidth,
  decodeCodes,
  decodeContainer,
  DEFAULT_MAX_BITS,
  encodeContainer,
  HEADER_BYTES,
  isContainer,
  LzwError,
  MAX_BITS_LIMIT,
  MIN_BITS,
  textToBytes,
  totalBits,
} from './lzw/core'
import { bytesToBase64, formatBinary, formatDecimal, formatHex, parseInput, type InputFormat, type OutputFormat } from './lzw/formats'
import {
  applyTheme,
  formatBytes,
  HISTORY_KEY,
  HISTORY_LIMIT,
  HISTORY_MAX_INPUT,
  load,
  loadTheme,
  save,
  timeAgo,
  type HistoryItem,
  type Theme,
} from './lib/storage'
import { Button, Card, CopyButton, IconButton, Segmented, Stat } from './components/ui'
import { Visualizer, VISUALIZER_LIMIT } from './components/Visualizer'

const MAX_FILE = 10 * 1024 * 1024
const DISPLAY_LIMIT = 200_000
const EXAMPLES = [
  { label: 'TOBEORNOT', text: 'TOBEORNOTTOBEORTOBEORNOT' },
  { label: 'banana', text: 'banana bandana banana bandana' },
  { label: 'abracadabra', text: 'abracadabra abracadabra abracadabra' },
  { label: 'emoji 🍌', text: '🍌🍌🍌 bananas 🍌🍌🍌 bananas' },
]

type Mode = 'compress' | 'decompress'
interface LoadedFile {
  name: string
  bytes: Uint8Array
}

function download(bytes: Uint8Array | string, name: string, type = 'application/octet-stream') {
  const blob = new Blob([typeof bytes === 'string' ? bytes : (bytes as Uint8Array<ArrayBuffer>)], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function readFile(file: File): Promise<Uint8Array> {
  return file.arrayBuffer().then((b) => new Uint8Array(b))
}

function clip(s: string) {
  return s.length > DISPLAY_LIMIT ? s.slice(0, DISPLAY_LIMIT) + `\n… (${(s.length - DISPLAY_LIMIT).toLocaleString()} more characters. Use Copy or Download for the rest.)` : s
}

function GithubMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-current">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

// ------------------------------------------------------------------------------------------------

export default function App() {
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [mode, setMode] = useState<Mode>('compress')
  const [maxBits, setMaxBits] = useState(() => load('lzw-nerb:maxBits', DEFAULT_MAX_BITS))
  const [history, setHistory] = useState<HistoryItem[]>(() => load(HISTORY_KEY, []))
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [restore, setRestore] = useState<HistoryItem | null>(null)
  const [restoreKey, setRestoreKey] = useState(0)

  useEffect(() => applyTheme(theme), [theme])
  useEffect(() => {
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [theme])
  useEffect(() => save('lzw-nerb:maxBits', maxBits), [maxBits])
  useEffect(() => save(HISTORY_KEY, history), [history])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(t)
  }, [toast])

  const addHistory = useCallback((item: Omit<HistoryItem, 'id' | 'createdAt'>) => {
    const entry: HistoryItem = { ...item, input: item.input.slice(0, HISTORY_MAX_INPUT), id: uid(), createdAt: Date.now() }
    setHistory((h) => [entry, ...h.filter((x) => !(x.mode === entry.mode && x.input === entry.input))].slice(0, HISTORY_LIMIT))
  }, [])

  const removeHistory = (id: string) => {
    const before = history
    setHistory((h) => h.filter((x) => x.id !== id))
    setToast({ text: 'Removed from history', undo: () => setHistory(before) })
  }
  const clearHistory = () => {
    const before = history
    setHistory([])
    setToast({ text: 'History cleared', undo: () => setHistory(before) })
  }

  const nextTheme: Record<Theme, Theme> = { system: 'dark', dark: 'light', light: 'system' }
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <a href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <img src="/favicon.svg" alt="" className="size-7" width={28} height={28} />
            LZW Nerb
            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-text">v2</span>
          </a>
          <nav className="flex items-center gap-1">
            <a href="#how" className="hidden rounded-lg px-3 py-1.5 text-sm text-muted transition hover:bg-surface-2 hover:text-fg sm:block">
              How it works
            </a>
            <a href="https://github.com/NerbFox/LZW_Nerb" target="_blank" rel="noreferrer" aria-label="Source code on GitHub" title="Source code on GitHub"
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted transition hover:bg-surface-2 hover:text-fg">
              <GithubMark />
            </a>
            <IconButton label={`Theme: ${theme} (click to change)`} onClick={() => setTheme(nextTheme[theme])}>
              <ThemeIcon className="size-4" />
            </IconButton>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-6 sm:py-8">
          <h1 className="max-w-2xl text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            LZW compression, <span className="text-accent">step by step.</span>
          </h1>
          <p className="mt-3 max-w-2xl text-pretty text-muted">
            Compress text or files with the Lempel-Ziv-Welch algorithm and see how the dictionary is built.
            It all runs in your browser, so nothing is uploaded.
          </p>
        </section>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented
                label="Mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'compress', label: 'Compress' },
                  { value: 'decompress', label: 'Decompress' },
                ]}
              />
              <label className="flex items-center gap-2 text-sm text-muted" title="Largest code size. Bigger = larger dictionary (better for long inputs).">
                Max code width
                <select
                  value={maxBits}
                  onChange={(e) => setMaxBits(Number(e.target.value))}
                  className="rounded-lg border border-line bg-surface px-2 py-1 font-mono text-sm text-fg"
                >
                  {Array.from({ length: MAX_BITS_LIMIT - MIN_BITS + 1 }, (_, i) => MIN_BITS + i).map((b) => (
                    <option key={b} value={b}>
                      {b} bits ({(2 ** b).toLocaleString()} entries)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {mode === 'compress' ? (
              <CompressPanel key={`c${restoreKey}`} maxBits={maxBits} onSave={addHistory} initial={restore?.mode === 'compress' ? restore.input : null} />
            ) : (
              <DecompressPanel key={`d${restoreKey}`} maxBits={maxBits} onSave={addHistory} initial={restore?.mode === 'decompress' ? restore.input : null} />
            )}
          </div>

          <div className="space-y-6 lg:sticky lg:top-20 lg:self-start">
            <QuickHow />
            <HistoryPanel
              items={history}
              onPick={(item) => {
                setMode(item.mode)
                if (item.maxBits !== maxBits) setMaxBits(item.maxBits)
                setRestore(item)
                setRestoreKey((k) => k + 1)
              }}
              onRemove={removeHistory}
              onClear={clearHistory}
            />
          </div>
        </div>

        <HowItWorks />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            Made by <a className="font-medium text-fg hover:text-accent" href="https://github.com/NerbFox" target="_blank" rel="noreferrer">Nigel Sahl</a>
            {' · '}Open source (MIT)
          </p>
          <p>Runs 100% in your browser. Nothing is uploaded or stored on a server.</p>
        </div>
      </footer>

      {toast && (
        <div role="status" className="animate-pop fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-line bg-surface-3 px-4 py-2.5 text-sm shadow-lg">
          {toast.text}
          {toast.undo && (
            <button
              type="button"
              className="font-semibold text-accent hover:underline"
              onClick={() => {
                toast.undo?.()
                setToast(null)
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------

function CompressPanel({
  maxBits,
  onSave,
  initial,
}: {
  maxBits: number
  onSave: (i: Omit<HistoryItem, 'id' | 'createdAt'>) => void
  initial: string | null
}) {
  const [text, setText] = useState(() => initial ?? load('lzw-nerb:draft', 'TOBEORNOTTOBEORTOBEORNOT'))
  const [file, setFile] = useState<LoadedFile | null>(null)
  const [format, setFormat] = useState<OutputFormat>('binary')
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const deferred = useDeferredValue(text)

  useEffect(() => {
    const t = setTimeout(() => save('lzw-nerb:draft', text.slice(0, HISTORY_MAX_INPUT)), 400)
    return () => clearTimeout(t)
  }, [text])

  const result = useMemo(() => {
    const bytes = file ? file.bytes : textToBytes(deferred)
    const { file: container, codes } = encodeContainer(bytes, maxBits, !file)
    const bits = totalBits(codes.length, maxBits)
    return { bytes, codes, container, bits, packedBytes: Math.ceil(bits / 8) }
  }, [deferred, file, maxBits])

  const output = useMemo(() => {
    if (result.codes.length === 0) return ''
    switch (format) {
      case 'binary':
        return formatBinary(result.codes, maxBits)
      case 'decimal':
        return formatDecimal(result.codes)
      case 'hex':
        return formatHex(result.container)
      case 'base64':
        return bytesToBase64(result.container)
    }
  }, [result, format, maxBits])

  const ratio = result.bytes.length ? result.packedBytes / result.bytes.length : 0
  const saving = result.bytes.length ? 1 - ratio : 0
  const entries = Math.min(Math.max(result.codes.length - 1, 0), 2 ** maxBits - 256)

  const record = () =>
    !file &&
    text &&
    onSave({ mode: 'compress', input: text, preview: text.slice(0, 80), maxBits, inputBytes: result.bytes.length, outputBytes: result.packedBytes })

  const openFile = async (f: File | undefined) => {
    setFileError('')
    if (!f) return
    if (f.size > MAX_FILE) return setFileError(`"${f.name}" is ${formatBytes(f.size)}. The limit is ${formatBytes(MAX_FILE)}.`)
    setFile({ name: f.name, bytes: await readFile(f) })
  }

  return (
    <>
      <Card className="overflow-hidden">
        <div
          className={`relative ${dragging ? 'ring-2 ring-accent ring-inset' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            openFile(e.dataTransfer.files[0])
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <label htmlFor="compress-input" className="text-sm font-medium">
              Input
            </label>
            <div className="flex flex-wrap items-center gap-1">
              {!file &&
                EXAMPLES.map((ex) => (
                  <button
                    key={ex.label}
                    type="button"
                    onClick={() => setText(ex.text)}
                    className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted transition hover:border-accent hover:text-fg"
                  >
                    {ex.label}
                  </button>
                ))}
              <Button variant="ghost" onClick={() => fileInput.current?.click()}>
                <FileUp className="size-4" /> Open file
              </Button>
              <input ref={fileInput} type="file" className="hidden" onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = '' }} />
            </div>
          </div>

          {file ? (
            <div className="flex items-center justify-between gap-3 px-4 py-6">
              <div className="min-w-0">
                <div className="truncate font-medium">{file.name}</div>
                <div className="text-sm text-muted">{formatBytes(file.bytes.length)}</div>
              </div>
              <Button variant="ghost" onClick={() => setFile(null)}>
                <X className="size-4" /> Back to text
              </Button>
            </div>
          ) : (
            <textarea
              id="compress-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              spellCheck={false}
              placeholder="Type or paste text… or drop a file here"
              className="block h-32 w-full resize-y bg-transparent px-4 py-3 font-mono text-sm leading-relaxed outline-none placeholder:text-faint"
            />
          )}
          {fileError && <p role="alert" className="border-t border-line bg-danger-soft px-4 py-2 text-sm text-danger">{fileError}</p>}
          <div className="flex items-center justify-between border-t border-line px-4 py-2 text-xs text-faint">
            <span>{file ? 'File' : `${text.length.toLocaleString()} characters`} · {formatBytes(result.bytes.length)} (UTF-8)</span>
            {text && !file && (
              <button type="button" className="hover:text-fg" onClick={() => setText('')}>
                Clear
              </button>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Input" value={formatBytes(result.bytes.length)} />
        <Stat label="Output" value={formatBytes(result.packedBytes)} hint="Packed codes, without the 14-byte file header" />
        <Stat
          label="Saved"
          value={result.bytes.length ? `${(saving * 100).toFixed(1)}%` : '-'}
          tone={result.bytes.length ? (saving > 0 ? 'ok' : 'warn') : undefined}
          hint="Short inputs often get bigger. LZW needs repeated text to save space."
        />
        <Stat label="Codes" value={result.codes.length.toLocaleString()} />
        <Stat label="New entries" value={entries.toLocaleString()} />
        <Stat label="Last code" value={result.codes.length ? `${codeWidth(result.codes.length - 1, maxBits)} bits` : '-'} hint="Width of the last code written" />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <Segmented
            size="sm"
            label="Output format"
            value={format}
            onChange={setFormat}
            options={[
              { value: 'binary', label: 'Binary' },
              { value: 'decimal', label: 'Decimal' },
              { value: 'hex', label: 'Hex (file)' },
              { value: 'base64', label: 'Base64 (file)' },
            ]}
          />
          <div className="flex items-center gap-1">
            {!file && (
              <IconButton label="Save to history" onClick={record} disabled={!text}>
                <Bookmark className="size-4" />
              </IconButton>
            )}
            <span onClickCapture={record}>
              <CopyButton text={output} />
            </span>
            <Button
              variant="ghost"
              disabled={result.codes.length === 0}
              onClick={() => {
                record()
                download(result.container, `${file ? file.name : 'text'}.lzw`)
              }}
            >
              <ArrowDownToLine className="size-4" /> .lzw
            </Button>
          </div>
        </div>
        <pre className="max-h-64 min-h-24 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-sm leading-relaxed text-fg">
          {output ? clip(output) : <span className="text-faint">The compressed result appears here.</span>}
        </pre>
        <p className="border-t border-line px-4 py-2 text-xs text-faint">
          {format === 'binary' && 'Each group is one code. Codes start at 9 bits and grow as the dictionary fills up.'}
          {format === 'decimal' && 'Codes 0-255 are single bytes; 256 and up are dictionary entries.'}
          {(format === 'hex' || format === 'base64') && `The complete .lzw file: ${HEADER_BYTES}-byte header + packed codes. Paste it into Decompress to get the original back.`}
        </p>
      </Card>

      {result.bytes.length > 0 &&
        (result.bytes.length <= VISUALIZER_LIMIT ? (
          <Visualizer key={`${maxBits}:${file ? file.name : deferred}`} bytes={result.bytes} maxBits={maxBits} />
        ) : (
          <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-muted">
            The step-by-step view works for inputs up to {VISUALIZER_LIMIT} bytes. Try one of the examples to see it.
          </p>
        ))}
    </>
  )
}

// ------------------------------------------------------------------------------------------------

function DecompressPanel({
  maxBits,
  onSave,
  initial,
}: {
  maxBits: number
  onSave: (i: Omit<HistoryItem, 'id' | 'createdAt'>) => void
  initial: string | null
}) {
  const [text, setText] = useState(initial ?? '')
  const [file, setFile] = useState<LoadedFile | null>(null)
  const [format, setFormat] = useState<InputFormat>('auto')
  const fileInput = useRef<HTMLInputElement>(null)
  const deferred = useDeferredValue(text)

  const result = useMemo((): { data: Uint8Array; text: string | null; how: string } | { error: string } | null => {
    try {
      if (file) {
        if (!isContainer(file.bytes)) return { error: `"${file.name}" is not an .lzw file made by LZW Nerb.` }
        const c = decodeContainer(file.bytes)
        return { data: c.data, text: c.isText ? bytesToText(c.data) : null, how: `.lzw file · ${c.maxBits}-bit codes` }
      }
      if (!deferred.trim()) return null
      const parsed = parseInput(deferred, format, maxBits)
      if (parsed.kind === 'container') {
        const c = decodeContainer(parsed.bytes)
        return { data: c.data, text: bytesToText(c.data), how: `Base64 .lzw file · ${c.maxBits}-bit codes` }
      }
      const data = decodeCodes(parsed.codes, maxBits)
      return { data, text: bytesToText(data), how: `${parsed.codes.length.toLocaleString()} ${parsed.format} codes · ${maxBits}-bit max` }
    } catch (e) {
      return { error: e instanceof LzwError ? e.message : 'Could not read this input.' }
    }
  }, [deferred, file, format, maxBits])

  const ok = result && 'data' in result ? result : null
  const record = () =>
    ok &&
    !file &&
    onSave({ mode: 'decompress', input: text, preview: (ok.text ?? '(binary data)').slice(0, 80), maxBits, inputBytes: text.length, outputBytes: ok.data.length })

  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <label htmlFor="decompress-input" className="text-sm font-medium">
            Compressed input
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {!file && (
              <Segmented
                size="sm"
                label="Input format"
                value={format}
                onChange={setFormat}
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'binary', label: 'Binary' },
                  { value: 'decimal', label: 'Decimal' },
                  { value: 'base64', label: 'Base64' },
                ]}
              />
            )}
            <Button variant="ghost" onClick={() => fileInput.current?.click()}>
              <FileUp className="size-4" /> Open .lzw
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".lzw,application/octet-stream"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) setFile({ name: f.name, bytes: await readFile(f) })
              }}
            />
          </div>
        </div>
        {file ? (
          <div className="flex items-center justify-between gap-3 px-4 py-6">
            <div className="min-w-0">
              <div className="truncate font-medium">{file.name}</div>
              <div className="text-sm text-muted">{formatBytes(file.bytes.length)}</div>
            </div>
            <Button variant="ghost" onClick={() => setFile(null)}>
              <X className="size-4" /> Back to text
            </Button>
          </div>
        ) : (
          <textarea
            id="decompress-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            placeholder="Paste binary codes (001010100 001001111 …), decimal codes (84 79 66 …) or Base64 of a .lzw file"
            className="block h-32 w-full resize-y bg-transparent px-4 py-3 font-mono text-sm leading-relaxed outline-none placeholder:text-faint"
          />
        )}
      </Card>

      {result && 'error' in result && (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {result.error}
        </p>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div className="text-sm font-medium">
            Original{' '}
            {ok && (
              <span className="font-normal text-muted">
                · {formatBytes(ok.data.length)} · {ok.how}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {!file && (
              <IconButton label="Save to history" onClick={record} disabled={!ok}>
                <Bookmark className="size-4" />
              </IconButton>
            )}
            {ok?.text != null && (
              <span onClickCapture={record}>
                <CopyButton text={ok.text} />
              </span>
            )}
            <Button
              variant="ghost"
              disabled={!ok}
              onClick={() => {
                if (!ok) return
                record()
                const name = file ? file.name.replace(/\.lzw$/i, '') || 'original' : ok.text != null ? 'original.txt' : 'original.bin'
                download(ok.data, name)
              }}
            >
              <ArrowDownToLine className="size-4" /> Download
            </Button>
          </div>
        </div>
        <pre className="max-h-80 min-h-24 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-sm leading-relaxed">
          {!ok ? (
            <span className="text-faint">The original text appears here.</span>
          ) : ok.text != null ? (
            clip(ok.text)
          ) : (
            <span className="text-muted">Binary data ({formatBytes(ok.data.length)}). Use Download to save it.</span>
          )}
        </pre>
      </Card>
    </>
  )
}

// ------------------------------------------------------------------------------------------------

function HistoryPanel({
  items,
  onPick,
  onRemove,
  onClear,
}: {
  items: HistoryItem[]
  onPick: (i: HistoryItem) => void
  onRemove: (id: string) => void
  onClear: () => void
}) {
  const [q, setQ] = useState('')
  const shown = q ? items.filter((i) => (i.input + ' ' + i.preview).toLowerCase().includes(q.toLowerCase())) : items
  return (
    <aside>
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <HistoryIcon className="size-4 text-muted" /> History
          </h2>
          <Button variant="danger" className="px-2 py-1 text-xs" onClick={onClear} disabled={items.length === 0}>
            <Trash2 className="size-3.5" /> Clear
          </Button>
        </div>
        {items.length > 0 && (
          <div className="border-b border-line px-3 py-2">
            <label className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-ring">
              <Search className="size-3.5 text-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search history"
                className="w-full bg-transparent text-sm outline-none placeholder:text-faint" />
            </label>
          </div>
        )}
        <ul className="max-h-[40vh] overflow-y-auto">
          {items.length === 0 && (
            <li className="px-4 py-6 text-center text-sm text-faint">
              Nothing saved yet. Copy, download or bookmark a result to keep it here. Stored only in this browser.
            </li>
          )}
          {shown.map((i) => (
            <li key={i.id} className="group flex items-start gap-2 border-b border-line px-3 py-2.5 last:border-0 hover:bg-surface-2">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onPick(i)}>
                <div className="flex items-center gap-2 text-[11px] text-faint">
                  <span className={`rounded px-1.5 py-px font-medium ${i.mode === 'compress' ? 'bg-accent-soft text-accent-text' : 'bg-ok-soft text-ok'}`}>
                    {i.mode === 'compress' ? 'Compressed' : 'Decompressed'}
                  </span>
                  {timeAgo(i.createdAt)}
                </div>
                <div className="mt-1 truncate font-mono text-xs text-fg">{i.preview || '(empty)'}</div>
                <div className="mt-0.5 text-[11px] text-faint">
                  {formatBytes(i.inputBytes)} → {formatBytes(i.outputBytes)} · {i.maxBits}-bit
                </div>
              </button>
              <IconButton label="Remove" className="size-7 opacity-60 group-hover:opacity-100" onClick={() => onRemove(i.id)}>
                <X className="size-3.5" />
              </IconButton>
            </li>
          ))}
        </ul>
      </Card>
    </aside>
  )
}

// ------------------------------------------------------------------------------------------------

function QuickHow() {
  const steps = [
    ['Start', 'The dictionary holds all 256 single bytes (codes 0-255).'],
    ['Grow', 'Extend the current string while it is still in the dictionary.'],
    ['Emit', 'When it is new, output the known part and add the longer string as the next code.'],
    ['Decode', 'The decoder rebuilds the same dictionary from the codes alone.'],
  ]
  return (
    <Card className="p-4">
      <h2 className="text-sm font-medium">How it works</h2>
      <ol className="mt-3 space-y-2.5">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3 text-sm">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-[11px] font-semibold text-accent-text">
              {i + 1}
            </span>
            <span className="text-muted">
              <span className="font-medium text-fg">{t}.</span> {d}
            </span>
          </li>
        ))}
      </ol>
      <a href="#how" className="mt-3 inline-block text-sm font-medium text-accent hover:underline">
        More details
      </a>
    </Card>
  )
}

function HowItWorks() {
  return (
    <section id="how" className="mt-16 scroll-mt-20">
      <h2 className="text-2xl font-semibold tracking-tight">How LZW works</h2>
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {[
          {
            t: '1 · Start with every byte',
            d: 'The dictionary begins with the 256 possible bytes, codes 0-255. Text is turned into UTF-8 bytes first, so any language or emoji works.',
          },
          {
            t: '2 · Grow the longest match',
            d: 'Read the input and keep extending the current string while it is still in the dictionary. When it is not, output the code of the known part and add the new, longer string as the next code (256, 257, …).',
          },
          {
            t: '3 · Decode without the dictionary',
            d: 'The decoder rebuilds the exact same dictionary from the codes alone, so nothing extra is stored. Repeated text becomes single codes, which is where the saving comes from.',
          },
        ].map((x) => (
          <Card key={x.t} className="p-5">
            <h3 className="font-medium">{x.t}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">{x.d}</p>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card className="p-5 text-sm leading-relaxed text-muted">
          <h3 className="font-medium text-fg">Variable-width codes</h3>
          <p className="mt-2">
            Codes start at 9 bits and grow by one bit each time the dictionary doubles, up to the max width you choose (9-16 bits). When the
            dictionary is full it is frozen and existing codes keep being used.
          </p>
        </Card>
        <Card className="p-5 text-sm leading-relaxed text-muted">
          <h3 className="font-medium text-fg">Why small inputs get bigger</h3>
          <p className="mt-2">
            Every code is at least 9 bits, but a plain byte is 8. LZW only wins once the text repeats itself. Try a long paragraph or a log file
            and watch the “Saved” number climb.
          </p>
        </Card>
      </div>
    </section>
  )
}
