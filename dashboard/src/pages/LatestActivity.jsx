import { useCallback, useMemo, useState } from 'react'
import { fetchFeed } from '../services/api.js'
import { usePolling } from '../hooks.js'
import { navigate, useLocation } from '../router.js'
import { getSeenAt } from '../seen.js'
import Avatar from '../components/Avatar.jsx'
import { getAuth } from '../services/api.js'
import { isProPlan } from '../plan.js'
import { collapseGroupSent, dayLabel, displayName, emailDetailPath, fmtTime, plusOthers, recipientInfo, timeAgo } from '../utils.js'

const TABS = [['all', 'All'], ['opens', 'Opens']]

/** "example.com/pricing" – short, readable form of a link for the feed. */
const shortUrl = (url) => {
  try {
    const u = new URL(url)
    const path = u.pathname === '/' ? '' : u.pathname
    const s = `${u.host.replace(/^www\./, '')}${path}`
    return s.length > 48 ? `${s.slice(0, 47)}…` : s
  } catch {
    return url
  }
}
const keyOf = (i) => (i.kind === 'sent' && i.groupId ? `sent:${i.groupId}:${i.at}` : `${i.kind}:${i.trackingId}:${i.at}`)

/* ---------- feed ---------- */

function FeedRow({ item, onSelect, since, pro }) {
  const people = item.recipients?.length
    ? item.recipients
    : [{ recipient: item.recipient, recipientName: item.recipientName, recipientType: item.recipientType || 'TO', trackingId: item.trackingId }]
  const r = recipientInfo(item.recipient, item.recipientName)
  const sentExtra = people.length > 1 ? people.length - 1 : r.others
  const sentWho = plusOthers(people[0] || r.first, (people.length > 1 ? people.length : r.others + 1))
  const who = r.first || 'Someone'
  const open = item.kind === 'open'
  const click = item.kind === 'click'
  const isNew = (open || click) && new Date(item.at) > new Date(since)
  const avatarName = displayName(people[0]) || item.subject
  return (
    <li
      onClick={() => onSelect(item)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(item))}
      tabIndex={0}
      className={`act-row${isNew ? ' fresh' : ''}`}
    >
      <span className={`act-ico ${click ? 'click' : open ? 'open' : 'sent'}`} aria-hidden="true">
        {click ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
            <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
          </svg>
        ) : open ? '✓✓' : '✓'}
      </span>
      <Avatar name={avatarName} size={32} />
      <div className="grow">
        <div>
          {click ? (
            pro
              ? (r.multiple ? <>A link in your email to <b>{who}</b> +{r.others} was clicked</> : <><b>{who}</b> clicked a link in your email</>)
              : <>A link in your email was clicked</>
          ) : open ? (
            pro
              ? (r.multiple || item.groupId
                ? <>Your email to <b>{who}</b>{r.multiple ? ` +${r.others}` : ''} was opened</>
                : <><b>{who}</b> opened your email</>)
              : <>Your email was opened</>
          ) : (
            <>You sent an email to <b>{sentWho.name}</b>{sentExtra > 0 && ` +${sentExtra}`}</>
          )}
        </div>
        <div className="muted small ellipsis">
          {item.subject || '(no subject)'}
          {click && item.url && <span className="link-chip" title={item.url}>{shortUrl(item.url)}</span>}
        </div>
      </div>
      <div className="muted small right" title={new Date(item.at).toLocaleString()}>
        {isNew && <span className="new-pill">NEW</span>}
        {fmtTime(item.at)}
        <div>{timeAgo(item.at)}</div>
      </div>
    </li>
  )
}

function Feed({ type, since, onUnauthorized, onSelect, pro }) {
  const [items, setItems] = useState([])
  const [next, setNext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const r = await fetchFeed({ type })
      const incoming = r.items.filter((i) => i.kind !== 'click')
      setItems((cur) => {
        const seen = new Set(cur.map(keyOf))
        const fresh = incoming.filter((i) => !seen.has(keyOf(i)))
        return [...fresh, ...cur].sort((a, b) => new Date(b.at) - new Date(a.at))
      })
      // only the very first load decides where "Load more" starts
      setNext((n) => (n === null ? r.nextBefore ?? false : n))
      setError('')
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [type, onUnauthorized])

  // 10 s refresh: new opens appear without reloading the page
  usePolling(load, 10_000, [load])

  const loadMore = async () => {
    setMore(true)
    try {
      const r = await fetchFeed({ type, before: next })
      const incoming = r.items.filter((i) => i.kind !== 'click')
      setItems((cur) => {
        const seen = new Set(cur.map(keyOf))
        return [...cur, ...incoming.filter((i) => !seen.has(keyOf(i)))]
      })
      setNext(r.nextBefore ?? false)
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setMore(false)
    }
  }

  const groups = useMemo(() => {
    const collapsed = collapseGroupSent(items)
    const out = []
    for (const it of collapsed) {
      const label = dayLabel(it.at)
      const last = out[out.length - 1]
      if (last && last.label === label) last.items.push(it)
      else out.push({ label, items: [it] })
    }
    return out
  }, [items])

  return (
    <>
      {error && <div className="error">{error}</div>}
      {loading && <div className="empty small">Loading…</div>}
      {!loading && items.length === 0 && (
        <div className="empty big">
          {type === 'opens'
            ? 'No opens detected yet. When someone opens a tracked email, it shows up here.'
            : 'No activity yet. Send an email from Gmail with the MailPulse extension.'}
        </div>
      )}
      {groups.map((g) => (
        <section key={g.label}>
          <h4 className="day">{g.label}</h4>
          <ul className="act-list">{g.items.map((i) => <FeedRow key={keyOf(i)} item={i} onSelect={onSelect} since={since} pro={pro} />)}</ul>
        </section>
      ))}
      {next && (
        <div className="more">
          <button className="btn ghost" onClick={loadMore} disabled={more}>{more ? 'Loading…' : 'Load more'}</button>
        </div>
      )}
    </>
  )
}

/* ---------- page ---------- */

export default function LatestActivity({ tab, onUnauthorized }) {
  const [since] = useState(getSeenAt)
  const { pathname } = useLocation()
  const from = tab === 'all' ? '/latest-activity' : `/latest-activity/${tab}`
  const pro = isProPlan(getAuth()?.plan)

  return (
    <div className="card">
      <div className="tab-head">
        <div className="utabs" role="tablist">
          {TABS.map(([v, label]) => (
            <button key={v} role="tab" aria-selected={tab === v} className={tab === v ? 'active' : ''} onClick={() => navigate(v === 'all' ? '/latest-activity' : `/latest-activity/${v}`)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <Feed
        key={`${tab}-${pathname}-${pro ? 'pro' : 'free'}`}
        type={tab === 'clicks' ? 'opens' : tab}
        since={since}
        onUnauthorized={onUnauthorized}
        pro={pro}
        onSelect={(item) => navigate(emailDetailPath(item.trackingId, from))}
      />
    </div>
  )
}
