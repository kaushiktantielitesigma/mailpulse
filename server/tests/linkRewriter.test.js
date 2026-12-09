import { describe, expect, it } from 'vitest'
// The extension's compose-side link logic is plain DOM/string code, so it is tested here with tiny fake nodes.
import { ORIGINAL_ATTR, collectLinks, normalizeUrl, rewriteLinks, splitTextUrls } from '../../extension/src/content/linkRewriter.js'

function anchor(href, text = '') {
  const attrs = new Map(href === undefined ? [] : [['href', href]])
  return {
    textContent: text,
    getAttribute: (n) => attrs.get(n) ?? null,
    setAttribute: (n, v) => attrs.set(n, String(v)),
    removeAttribute: (n) => attrs.delete(n),
  }
}
const bodyOf = (...anchors) => ({ querySelectorAll: () => anchors })

describe('splitTextUrls (plain-text addresses typed or pasted in the body)', () => {
  it('finds https:// and www. addresses and leaves trailing punctuation out', () => {
    expect(splitTextUrls('see https://www.miihealth.ai/technology')).toEqual([
      { text: 'see ' },
      { text: 'https://www.miihealth.ai/technology', url: 'https://www.miihealth.ai/technology' },
    ])
    expect(splitTextUrls('Open www.example.com/a, then (https://x.org/b).')).toEqual([
      { text: 'Open ' },
      { text: 'www.example.com/a', url: 'https://www.example.com/a' },
      { text: ', then (' },
      { text: 'https://x.org/b', url: 'https://x.org/b' },
      { text: ').' },
    ])
  })
  it('ignores text without a web address and Gmail links', () => {
    expect(splitTextUrls('hello team')).toEqual([{ text: 'hello team' }])
    expect(splitTextUrls('mail.google.com https://mail.google.com/mail/u/0')).toEqual([{ text: 'mail.google.com https://mail.google.com/mail/u/0' }])
  })
})

describe('normalizeUrl', () => {
  it('accepts web links and rejects everything else', () => {
    expect(normalizeUrl('https://example.com')).toBe('https://example.com/')
    expect(normalizeUrl('http://example.org/a?b=1#c')).toBe('http://example.org/a?b=1#c')
    for (const bad of ['mailto:a@b.com', 'tel:+123', 'javascript:alert(1)', 'data:text/html,hi', '#top', '/relative', '', null, undefined, 'https://u:p@example.com', 'https://mail.google.com/mail/u/0/#inbox', `https://example.com/${'a'.repeat(2100)}`]) {
      expect(normalizeUrl(bad)).toBeNull()
    }
  })
})

describe('collectLinks', () => {
  it('collects unique web links with their visible text, skipping mailto, anchors and tracked links', () => {
    const body = bodyOf(
      anchor('https://example.com/deck', '  My deck  '),
      anchor('https://example.com/deck', 'duplicate'),
      anchor('mailto:me@x.com', 'mail me'),
      anchor('#section', 'jump'),
      anchor('https://api.test/l/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'already tracked'),
      anchor('http://example.org', 'Org'),
    )
    expect(collectLinks(body, 'https://api.test')).toEqual([
      { url: 'https://example.com/deck', label: 'My deck' },
      { url: 'http://example.org/', label: 'Org' },
    ])
  })

  it('caps at 30 links, ignores already rewritten anchors and handles an empty or missing body', () => {
    const many = Array.from({ length: 40 }, (_, i) => anchor(`https://example.com/${i}`, `l${i}`))
    expect(collectLinks(bodyOf(...many))).toHaveLength(30)
    const done = anchor('https://api.test/l/x', 'x')
    done.setAttribute(ORIGINAL_ATTR, 'https://example.com/')
    expect(collectLinks(bodyOf(done))).toEqual([])
    expect(collectLinks(null)).toEqual([])
    expect(collectLinks(bodyOf())).toEqual([])
  })
})

describe('rewriteLinks', () => {
  it('rewrites matching anchors (including duplicates), keeps text, drops the Gmail redirect cache', () => {
    const a1 = anchor('https://example.com/deck', 'Deck')
    a1.setAttribute('data-saferedirecturl', 'https://www.google.com/url?q=https://example.com/deck')
    const a2 = anchor('https://example.com/deck', 'Deck again')
    const other = anchor('https://untracked.test/', 'Other')
    const mail = anchor('mailto:me@x.com', 'Mail')
    const n = rewriteLinks(bodyOf(a1, a2, other, mail), [
      { url: 'https://example.com/deck', trackedUrl: 'https://api.test/l/TOKEN1' },
    ])
    expect(n).toBe(2)
    expect(a1.getAttribute('href')).toBe('https://api.test/l/TOKEN1')
    expect(a1.getAttribute(ORIGINAL_ATTR)).toBe('https://example.com/deck')
    expect(a1.getAttribute('data-saferedirecturl')).toBeNull()
    expect(a1.textContent).toBe('Deck')
    expect(a2.getAttribute('href')).toBe('https://api.test/l/TOKEN1')
    expect(other.getAttribute('href')).toBe('https://untracked.test/')
    expect(mail.getAttribute('href')).toBe('mailto:me@x.com')
  })

  it('is idempotent and tolerates garbage input', () => {
    const a = anchor('https://example.com/', 'x')
    const answer = [{ url: 'https://example.com/', trackedUrl: 'https://api.test/l/T' }]
    expect(rewriteLinks(bodyOf(a), answer)).toBe(1)
    expect(rewriteLinks(bodyOf(a), answer)).toBe(0)
    expect(rewriteLinks(bodyOf(anchor('https://example.com/')), [null, { url: 5 }, { url: 'https://example.com/' }])).toBe(0)
    expect(rewriteLinks(null, answer)).toBe(0)
  })
})
