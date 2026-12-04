import { describe, it, expect, afterEach, vi } from 'vitest'
import { lookupNoteBySpend } from './lnurlcash-melt.js'

const RealURL = URL

const UNREADABLE = '#unreadable'

/** Replaces URL with one whose href is a string the constructor refuses, while the original input parses. */
const stubUnreadable = () => {
  const mutated: string[] = []
  class StubURL extends RealURL {
    constructor(input: string | URL, base?: string | URL) {
      if (String(input).endsWith(UNREADABLE)) throw new TypeError('Invalid URL')
      super(input, base)
      const params = this.searchParams
      for (const name of ['set', 'delete', 'append'] as const) {
        const original = params[name].bind(params) as (...args: string[]) => void
        ;(params as unknown as Record<string, unknown>)[name] = (...args: string[]) => {
          mutated.push(name)
          original(...args)
        }
      }
    }
    override get href(): string {
      return super.href + UNREADABLE
    }
  }
  vi.stubGlobal('URL', StubURL)
  return mutated
}

describe('lookupNoteBySpend URL handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('refuses a note URL that does not read back, before changing any part of it', async () => {
    const noteUrl = 'https://mint.example/note?sig=abc'
    const mutated = stubUnreadable()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    await expect(lookupNoteBySpend(noteUrl, 'k1value')).rejects.toThrow(TypeError)
    expect(mutated).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('still strips the certificate and sets k1 on an ordinary URL', async () => {
    let requested = ''
    vi.stubGlobal('fetch', async (input: unknown) => {
      requested = String(input instanceof RealURL ? input.href : input)
      return new Response(
        JSON.stringify({ tag: 'withdrawRequest', callback: 'https://mint.example/cb', maxWithdrawable: 5, k1: 'k1value' }),
        { headers: { 'content-type': 'application/json' } },
      )
    })
    const info = await lookupNoteBySpend('https://mint.example/note?sig=abc&c=cs1x&amount=3&keep=1', 'k1value')
    const url = new RealURL(requested)
    expect(url.searchParams.get('k1')).toBe('k1value')
    expect(url.searchParams.get('keep')).toBe('1')
    expect(url.searchParams.has('sig')).toBe(false)
    expect(url.searchParams.has('c')).toBe(false)
    expect(url.searchParams.has('amount')).toBe(false)
    expect(info.maxWithdrawable).toBe(5)
  })
})
