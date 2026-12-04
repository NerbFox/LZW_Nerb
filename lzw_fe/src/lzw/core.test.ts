import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  codeWidth,
  decodeCodes,
  decodeContainer,
  encodeBytes,
  encodeContainer,
  LzwError,
  packCodes,
  textToBytes,
  bytesToText,
  traceEncode,
  unpackCodes,
  MIN_BITS,
  MAX_BITS_LIMIT,
} from './core'
import { bytesToBase64, formatBinary, formatDecimal, parseInput } from './formats'

const roundTrip = (s: string, bits = 12) => bytesToText(decodeCodes(encodeBytes(textToBytes(s), bits), bits))

describe('LZW core', () => {
  it('matches the classic TOBEORNOT example', () => {
    const codes = encodeBytes(textToBytes('TOBEORNOTTOBEORTOBEORNOT'))
    expect(codes).toEqual([84, 79, 66, 69, 79, 82, 78, 79, 84, 256, 258, 260, 265, 259, 261, 263])
    expect(roundTrip('TOBEORNOTTOBEORTOBEORNOT')).toBe('TOBEORNOTTOBEORTOBEORNOT')
  })

  it('handles the KwKwK case', () => {
    for (const s of ['aaaaaaa', 'abababab', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']) {
      expect(roundTrip(s)).toBe(s)
    }
  })

  it('handles empty and single-character input', () => {
    expect(encodeBytes(new Uint8Array())).toEqual([])
    expect(decodeCodes([])).toEqual(new Uint8Array())
    expect(roundTrip('x')).toBe('x')
  })

  it('handles unicode and emoji (UTF-8)', () => {
    for (const s of ['héllo wörld', 'こんにちは世界', '👋🌍👋🌍👋🌍', 'Selamat pagi, dunia! 🇮🇩']) {
      expect(roundTrip(s)).toBe(s)
    }
  })

  it('keeps working when the dictionary is full (frozen)', () => {
    const big = Array.from({ length: 4000 }, (_, i) => String.fromCharCode(97 + ((i * 7919) % 26))).join('')
    expect(roundTrip(big, 9)).toBe(big)
  })

  it('code widths grow from 9 bits and stop at maxBits', () => {
    expect(codeWidth(0, 12)).toBe(MIN_BITS)
    expect(codeWidth(256, 12)).toBe(9)
    expect(codeWidth(257, 12)).toBe(10)
    expect(codeWidth(100000, 12)).toBe(12)
  })

  it('rejects invalid codes with a helpful error', () => {
    expect(() => decodeCodes([300])).toThrow(LzwError)
    expect(() => decodeCodes([65, 999])).toThrow(/dictionary only has/)
    expect(() => decodeCodes([65, -1])).toThrow(LzwError)
    expect(() => encodeBytes(new Uint8Array([1]), 8)).toThrow(LzwError)
  })

  it('round-trips any bytes for any max width (property test)', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 3000 }), fc.integer({ min: MIN_BITS, max: MAX_BITS_LIMIT }), (bytes, bits) => {
        expect(decodeCodes(encodeBytes(bytes, bits), bits)).toEqual(bytes)
      }),
      { numRuns: 300 },
    )
  })

  it('round-trips repetitive data (property test)', () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('a', 'b', 'c'), maxLength: 5000 }), (s) => {
        expect(roundTrip(s, 9)).toBe(s)
      }),
      { numRuns: 200 },
    )
  })

  it('round-trips any unicode text (property test)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 500 }), (s) => {
        expect(roundTrip(s)).toBe(s)
      }),
    )
  })

  it('packs and unpacks codes', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 2000 }), (bytes) => {
        const codes = encodeBytes(bytes, 12)
        expect(unpackCodes(packCodes(codes, 12), codes.length, 12)).toEqual(codes)
      }),
    )
  })

  it('container round-trip and damage detection', () => {
    const input = textToBytes('banana bandana banana 🍌')
    const { file } = encodeContainer(input, 12, true)
    const back = decodeContainer(file)
    expect(Array.from(back.data)).toEqual(Array.from(input))
    expect(back.isText).toBe(true)
    const broken = file.slice(0, file.length - 2)
    expect(() => decodeContainer(broken)).toThrow(LzwError)
    expect(() => decodeContainer(textToBytes('hello world, not lzw'))).toThrow(/header/)
  })

  it('trace emits the same codes as the encoder', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 400 }), (bytes) => {
        const emitted = traceEncode(bytes, 12)
          .map((s) => s.emit)
          .filter((x): x is number => x !== null)
        expect(emitted).toEqual(encodeBytes(bytes, 12))
      }),
    )
  })
})

describe('text formats', () => {
  it('binary, decimal and base64 round-trip', () => {
    const text = 'hui hui hui hui hui hui'
    const codes = encodeBytes(textToBytes(text))
    const bin = parseInput(formatBinary(codes, 12), 'auto', 12)
    expect(bin).toEqual({ kind: 'codes', format: 'binary', codes })
    const dec = parseInput(formatDecimal(codes), 'auto', 12)
    expect(dec).toEqual({ kind: 'codes', format: 'decimal', codes })
    const b64 = parseInput(bytesToBase64(encodeContainer(textToBytes(text), 12, true).file), 'auto', 12)
    expect(b64.kind).toBe('container')
  })

  it('splits one long bit string by the variable widths', () => {
    const codes = encodeBytes(textToBytes('abracadabra abracadabra'))
    const joined = formatBinary(codes, 12).replace(/ /g, '')
    expect(parseInput(joined, 'binary', 12)).toEqual({ kind: 'codes', format: 'binary', codes })
  })

  it('still decodes output from the old v1 app (fixed-width binary groups)', () => {
    // v1 padded every code to the same width; "hui hui hui hui hui hui"
    const codes = encodeBytes(textToBytes('hui hui hui hui hui hui'))
    const maxW = Math.max(...codes.map((c) => c.toString(2).length), 8)
    const v1 = codes.map((c) => c.toString(2).padStart(maxW, '0')).join(' ')
    const parsed = parseInput(v1, 'auto', 12)
    if (parsed.kind !== 'codes') throw new Error('expected codes')
    expect(bytesToText(decodeCodes(parsed.codes, 12))).toBe('hui hui hui hui hui hui')
  })

  it('gives clear errors', () => {
    expect(() => parseInput('', 'auto', 12)).toThrow(/Paste/)
    expect(() => parseInput('12 abc', 'decimal', 12)).toThrow(/whole number/)
    expect(() => parseInput('aGVsbG8=', 'base64', 12)).toThrow(/LZW Nerb file/)
  })
})
