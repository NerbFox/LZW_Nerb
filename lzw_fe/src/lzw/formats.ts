import { codeWidth, LzwError, isContainer } from './core'

export type OutputFormat = 'binary' | 'decimal' | 'hex' | 'base64'
export type InputFormat = 'auto' | 'binary' | 'decimal' | 'base64'

/** Codes as binary groups, each padded to its own width: "001010100 001001111 …" */
export function formatBinary(codes: readonly number[], maxBits: number): string {
  return codes.map((c, i) => c.toString(2).padStart(codeWidth(i, maxBits), '0')).join(' ')
}

export function formatDecimal(codes: readonly number[]): string {
  return codes.join(' ')
}

export function formatHex(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i++) parts.push(bytes[i].toString(16).padStart(2, '0'))
  return parts.join(' ')
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(s)
}

export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new LzwError('This is not valid Base64.')
  let bin: string
  try {
    bin = atob(clean)
  } catch {
    throw new LzwError('This is not valid Base64.')
  }
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export type ParsedInput =
  | { kind: 'codes'; codes: number[]; format: 'binary' | 'decimal' }
  | { kind: 'container'; bytes: Uint8Array }

export function detectFormat(text: string): Exclude<InputFormat, 'auto'> {
  const t = text.trim()
  if (/^[01\s]+$/.test(t) && t.split(/\s+/).some((tok) => tok.length >= 8)) return 'binary'
  if (/^[\d\s,;]+$/.test(t)) return 'decimal'
  return 'base64'
}

/** Parse what the user pasted into the decompress box. */
export function parseInput(text: string, format: InputFormat, maxBits: number): ParsedInput {
  const t = text.trim()
  if (!t) throw new LzwError('Paste compressed data first.')
  const f = format === 'auto' ? detectFormat(t) : format

  if (f === 'binary') {
    if (!/^[01\s]+$/.test(t)) throw new LzwError('Binary input may only contain 0, 1 and spaces.')
    const tokens = t.split(/\s+/)
    if (tokens.length > 1) return { kind: 'codes', format: 'binary', codes: tokens.map((tok) => parseInt(tok, 2)) }
    // one long run of bits: split it using the variable code widths
    const bits = tokens[0]
    const codes: number[] = []
    let pos = 0
    for (let i = 0; ; i++) {
      const w = codeWidth(i, maxBits)
      if (pos + w > bits.length) {
        if (/1/.test(bits.slice(pos))) throw new LzwError('The bit string ends in the middle of a code.')
        break
      }
      codes.push(parseInt(bits.slice(pos, pos + w), 2))
      pos += w
    }
    return { kind: 'codes', format: 'binary', codes }
  }

  if (f === 'decimal') {
    const tokens = t.split(/[\s,;]+/).filter(Boolean)
    const codes = tokens.map((tok) => {
      if (!/^\d+$/.test(tok)) throw new LzwError(`"${tok}" is not a whole number.`)
      return Number(tok)
    })
    return { kind: 'codes', format: 'decimal', codes }
  }

  const bytes = base64ToBytes(t)
  if (!isContainer(bytes)) {
    throw new LzwError('Base64 input must be an LZW Nerb file (it starts with the "LZW" header). Use Binary or Decimal for plain codes.')
  }
  return { kind: 'container', bytes }
}
