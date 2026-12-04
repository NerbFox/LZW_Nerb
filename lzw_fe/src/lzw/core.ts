/**
 * LZW (Lempel–Ziv–Welch) over bytes, with variable-width codes.
 *
 * - The dictionary starts with the 256 single bytes (codes 0–255); new entries get 256, 257, …
 * - When the dictionary reaches 2^maxBits entries it is frozen (no new entries, codes keep working).
 * - Code width for the i-th emitted code depends only on i, so encoder and decoder always agree:
 *   when code i is written the encoder's dictionary has min(256 + i, 2^maxBits) entries, so every
 *   possible code fits in bitLength(size - 1) bits (never fewer than 9).
 * - Text is encoded as UTF-8 first, so every language and emoji works.
 */

export const MIN_BITS = 9
export const MAX_BITS_LIMIT = 16
export const DEFAULT_MAX_BITS = 12

export class LzwError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LzwError'
  }
}

function checkMaxBits(maxBits: number): void {
  if (!Number.isInteger(maxBits) || maxBits < MIN_BITS || maxBits > MAX_BITS_LIMIT) {
    throw new LzwError(`Max code width must be a whole number from ${MIN_BITS} to ${MAX_BITS_LIMIT} (got ${maxBits}).`)
  }
}

function bitLength(n: number): number {
  return n <= 0 ? 1 : Math.floor(Math.log2(n)) + 1
}

/** Width in bits of the code at position `index` (0-based). */
export function codeWidth(index: number, maxBits: number): number {
  const size = Math.min(256 + index, 2 ** maxBits)
  return Math.max(MIN_BITS, bitLength(size - 1))
}

/** Compress bytes into a list of dictionary codes. */
export function encodeBytes(input: Uint8Array, maxBits: number = DEFAULT_MAX_BITS): number[] {
  checkMaxBits(maxBits)
  if (input.length === 0) return []
  const maxSize = 2 ** maxBits
  const dict = new Map<number, number>() // key = prefixCode * 256 + nextByte
  let next = 256
  let w = input[0]
  const out: number[] = []
  for (let i = 1; i < input.length; i++) {
    const c = input[i]
    const key = w * 256 + c
    const hit = dict.get(key)
    if (hit !== undefined) {
      w = hit
      continue
    }
    out.push(w)
    if (next < maxSize) dict.set(key, next++)
    w = c
  }
  out.push(w)
  return out
}

/** Decompress a list of codes back into bytes. Throws LzwError on invalid input. */
export function decodeCodes(codes: readonly number[], maxBits: number = DEFAULT_MAX_BITS): Uint8Array {
  checkMaxBits(maxBits)
  if (codes.length === 0) return new Uint8Array(0)
  const maxSize = 2 ** maxBits
  const prefix = new Int32Array(maxSize)
  const suffix = new Uint8Array(maxSize)
  const length = new Int32Array(maxSize)
  const first = new Uint8Array(maxSize)
  for (let i = 0; i < 256; i++) {
    prefix[i] = -1
    suffix[i] = i
    length[i] = 1
    first[i] = i
  }
  let size = 256
  let out = new Uint8Array(Math.max(64, codes.length * 2))
  let pos = 0

  const write = (code: number) => {
    const len = length[code]
    if (pos + len > out.length) {
      const bigger = new Uint8Array(Math.max(out.length * 2, pos + len))
      bigger.set(out)
      out = bigger
    }
    let c = code
    for (let p = pos + len - 1; p >= pos; p--) {
      out[p] = suffix[c]
      c = prefix[c]
    }
    pos += len
  }

  const check = (code: number, i: number) => {
    if (!Number.isInteger(code) || code < 0) {
      throw new LzwError(`Code #${i + 1} (${code}) is not a valid code.`)
    }
  }

  let prev = codes[0]
  check(prev, 0)
  if (prev > 255) {
    throw new LzwError(`Code #1 is ${prev}, but the first code must be a single byte (0–255).`)
  }
  write(prev)

  for (let i = 1; i < codes.length; i++) {
    const code = codes[i]
    check(code, i)
    if (code < size) {
      if (size < maxSize) {
        prefix[size] = prev
        suffix[size] = first[code]
        length[size] = length[prev] + 1
        first[size] = first[prev]
        size++
      }
      write(code)
    } else if (code === size && size < maxSize) {
      // The "KwKwK" case: the code is the entry being created right now = prev + first byte of prev.
      prefix[size] = prev
      suffix[size] = first[prev]
      length[size] = length[prev] + 1
      first[size] = first[prev]
      size++
      write(code)
    } else {
      throw new LzwError(
        `Code #${i + 1} is ${code}, but the dictionary only has ${size} entries at that point. ` +
          `The data may be damaged, or it was made with a different max code width.`,
      )
    }
    prev = code
  }
  return out.slice(0, pos)
}

/** Total number of bits needed for these codes. */
export function totalBits(count: number, maxBits: number): number {
  let bits = 0
  for (let i = 0; i < count; i++) bits += codeWidth(i, maxBits)
  return bits
}

/** Pack codes into bytes, most significant bit first. */
export function packCodes(codes: readonly number[], maxBits: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(totalBits(codes.length, maxBits) / 8))
  let pos = 0
  for (let i = 0; i < codes.length; i++) {
    const w = codeWidth(i, maxBits)
    const code = codes[i]
    for (let b = w - 1; b >= 0; b--) {
      if ((code >> b) & 1) out[pos >> 3] |= 0x80 >> (pos & 7)
      pos++
    }
  }
  return out
}

/** Unpack `count` codes from bytes. */
export function unpackCodes(data: Uint8Array, count: number, maxBits: number): number[] {
  const need = totalBits(count, maxBits)
  if (need > data.length * 8) throw new LzwError('The data is shorter than expected (truncated?).')
  const codes: number[] = new Array(count)
  let pos = 0
  for (let i = 0; i < count; i++) {
    const w = codeWidth(i, maxBits)
    let v = 0
    for (let b = 0; b < w; b++) {
      v = (v << 1) | ((data[pos >> 3] >> (7 - (pos & 7))) & 1)
      pos++
    }
    codes[i] = v
  }
  return codes
}

// ---------------------------------------------------------------------------------------------
// .lzw container: "LZW" + version(1) + maxBits(1) + flags(1) + originalLength(u32) + codeCount(u32) + packed codes
// ---------------------------------------------------------------------------------------------

const MAGIC = [0x4c, 0x5a, 0x57] // "LZW"
const VERSION = 2
export const HEADER_BYTES = 14
const FLAG_TEXT = 1

export interface Container {
  data: Uint8Array
  maxBits: number
  isText: boolean
  codes: number[]
}

export function encodeContainer(input: Uint8Array, maxBits: number, isText: boolean): { file: Uint8Array; codes: number[] } {
  if (input.length > 0xffffffff) throw new LzwError('Input is too large.')
  const codes = encodeBytes(input, maxBits)
  const packed = packCodes(codes, maxBits)
  const file = new Uint8Array(HEADER_BYTES + packed.length)
  const view = new DataView(file.buffer)
  file.set(MAGIC, 0)
  file[3] = VERSION
  file[4] = maxBits
  file[5] = isText ? FLAG_TEXT : 0
  view.setUint32(6, input.length)
  view.setUint32(10, codes.length)
  file.set(packed, HEADER_BYTES)
  return { file, codes }
}

export function isContainer(bytes: Uint8Array): boolean {
  return bytes.length >= HEADER_BYTES && bytes[0] === MAGIC[0] && bytes[1] === MAGIC[1] && bytes[2] === MAGIC[2]
}

export function decodeContainer(bytes: Uint8Array): Container {
  if (!isContainer(bytes)) throw new LzwError('This is not an LZW Nerb file (missing "LZW" header).')
  if (bytes[3] !== VERSION) throw new LzwError(`Unsupported file version ${bytes[3]}.`)
  const maxBits = bytes[4]
  checkMaxBits(maxBits)
  const isText = (bytes[5] & FLAG_TEXT) !== 0
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const originalLength = view.getUint32(6)
  const count = view.getUint32(10)
  const codes = unpackCodes(bytes.subarray(HEADER_BYTES), count, maxBits)
  const data = decodeCodes(codes, maxBits)
  if (data.length !== originalLength) {
    throw new LzwError(`Decoded ${data.length} bytes but the header says ${originalLength}. The file is damaged.`)
  }
  return { data, maxBits, isText, codes }
}

// ---------------------------------------------------------------------------------------------
// Step-by-step trace for the visualizer
// ---------------------------------------------------------------------------------------------

export interface TraceStep {
  /** index of the next input byte `c` (input.length on the final flush step) */
  index: number
  /** bytes of the current string w */
  w: number[]
  /** next byte, or null on the final flush */
  c: number | null
  /** true if w + c was already in the dictionary */
  found: boolean
  /** code written in this step (null if none) */
  emit: number | null
  /** dictionary entry created in this step */
  added: { code: number; bytes: number[] } | null
  /** dictionary was full, so nothing could be added */
  full: boolean
}

export function traceEncode(input: Uint8Array, maxBits: number = DEFAULT_MAX_BITS): TraceStep[] {
  checkMaxBits(maxBits)
  const steps: TraceStep[] = []
  if (input.length === 0) return steps
  const maxSize = 2 ** maxBits
  const dict = new Map<number, number>()
  let next = 256
  let wCode = input[0]
  let w = [input[0]]
  for (let i = 1; i < input.length; i++) {
    const c = input[i]
    const key = wCode * 256 + c
    const hit = dict.get(key)
    if (hit !== undefined) {
      steps.push({ index: i, w: [...w], c, found: true, emit: null, added: null, full: false })
      w = [...w, c]
      wCode = hit
      continue
    }
    const canAdd = next < maxSize
    const added = canAdd ? { code: next, bytes: [...w, c] } : null
    steps.push({ index: i, w: [...w], c, found: false, emit: wCode, added, full: !canAdd })
    if (canAdd) dict.set(key, next++)
    w = [c]
    wCode = c
  }
  steps.push({ index: input.length, w: [...w], c: null, found: false, emit: wCode, added: null, full: false })
  return steps
}

// ---------------------------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------------------------

const encoder = new TextEncoder()
export function textToBytes(text: string): Uint8Array {
  return encoder.encode(text)
}

/** Decode UTF-8; returns null if the bytes are not valid UTF-8 text. */
export function bytesToText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** Human-friendly label for one byte (used in the visualizer and dictionary table). */
export function byteLabel(b: number): string {
  if (b === 0x20) return '␣'
  if (b === 0x0a) return '↵'
  if (b === 0x09) return '⇥'
  if (b > 0x20 && b < 0x7f) return String.fromCharCode(b)
  return `\\x${b.toString(16).padStart(2, '0')}`
}

/** Readable label for a byte string: decode as UTF-8 if possible, else byte labels. */
export function bytesLabel(bytes: readonly number[]): string {
  const text = bytesToText(Uint8Array.from(bytes))
  const hasControl = text !== null && Array.from(text).some((ch) => { const c = ch.codePointAt(0) ?? 0; return c < 0x20 || c === 0x7f })
  if (text !== null && !hasControl) return text.replace(/ /g, '␣')
  return bytes.map(byteLabel).join('')
}
