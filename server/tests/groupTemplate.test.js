import { describe, expect, it } from 'vitest'
// Extension compose-side rules for group tracking (plain DOM code, tested with tiny fake nodes).
import { MAX_GROUP_RECIPIENTS, PIXEL_PLACEHOLDER, groupBlocker, linkPlaceholder } from '../../extension/src/content/groupTemplate.js'
import { PIXEL_PLACEHOLDER as SERVER_PIXEL, linkPlaceholder as serverLink } from '../src/controllers/group.controller.js'

const img = (src, attrs = {}) => ({
  getAttribute: (n) => (n === 'src' ? src : attrs[n] ?? null),
  hasAttribute: (n) => n in attrs,
})
const bodyWith = (...imgs) => ({ querySelectorAll: () => imgs })
const rootWith = ({ subjectVisible = true, attachment = false } = {}) => ({
  querySelector: (sel) => {
    if (sel.includes('subjectbox')) return { offsetParent: subjectVisible ? {} : null }
    if (sel.includes('attach')) return attachment ? {} : null
    return null
  },
})
const people = (n) => Array.from({ length: n }, (_, i) => ({ email: `p${i}@x.com`, name: '', type: 'TO' }))
const ok = (over = {}) => ({ root: rootWith(), body: bodyWith(), subject: 'Plan', recipients: people(3), ...over })

describe('group tracking: which emails go out as one copy per recipient', () => {
  it('placeholders match the server', () => {
    expect(PIXEL_PLACEHOLDER).toBe(SERVER_PIXEL)
    expect(linkPlaceholder(7)).toBe(serverLink(7))
  })

  it('accepts a new email to several people', () => {
    expect(groupBlocker(ok())).toBeNull()
    expect(groupBlocker(ok({ body: bodyWith(img('https://ci3.googleusercontent.com/sig.png')) }))).toBeNull()
    expect(groupBlocker(ok({ body: bodyWith(img('https://api/track/x.gif', { 'data-mailpulse-pixel': '1' })) }))).toBeNull()
  })

  it('finds the subject above the body+Send element (Gmail layout) through the finder', () => {
    const narrowRoot = { querySelector: () => null } // body + Send only: no subject inside
    const find = (sel) => (sel.includes('subjectbox') ? { offsetParent: {} } : null)
    expect(groupBlocker(ok({ root: narrowRoot, find }))).toBeNull()
    expect(groupBlocker(ok({ root: narrowRoot }))).toBe('reply in a thread')
  })

  it('keeps the normal send for the v1 limits', () => {
    expect(groupBlocker(ok({ recipients: people(1) }))).toBe('single recipient')
    expect(groupBlocker(ok({ recipients: people(MAX_GROUP_RECIPIENTS + 1) }))).toMatch(/more than/)
    expect(groupBlocker(ok({ subject: 'Re: Plan' }))).toBe('reply or forward')
    expect(groupBlocker(ok({ subject: 'Fwd: Plan' }))).toBe('reply or forward')
    expect(groupBlocker(ok({ root: rootWith({ subjectVisible: false }) }))).toBe('reply in a thread')
    expect(groupBlocker(ok({ root: rootWith({ attachment: true }) }))).toBe('attachments')
    expect(groupBlocker(ok({ body: bodyWith(img('blob:https://mail.google.com/123')) }))).toBe('inline image')
    expect(groupBlocker(ok({ body: bodyWith(img('https://mail.google.com/mail/u/0?view=att&th=1')) }))).toBe('inline image')
    expect(groupBlocker(ok({ body: null }))).toBe('plain-text compose')
  })
})
