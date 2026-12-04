import { useCallback, useMemo, useState } from 'react'
import { fetchInsights } from '../services/api.js'
import { usePolling } from '../hooks.js'
import { fmtDuration } from '../utils.js'
/* ---------- insights ---------- */

const pad = (n) => String(n).padStart(2, '0')
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}` }
const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`

function Bars({ data, height = 120, label, tick }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <div className="bars" role="img" aria-label={label}>
      {data.map((d, i) => (
        <div className="bar-col" key={i} title={`${d.title}: ${d.value}`}>
          <div className="bar-val">{d.value || ''}</div>
          <div className="bar" style={{ height: `${Math.max(d.value ? 4 : 1, (d.value / max) * height)}px` }} />
          <div className="bar-x">{tick(d, i)}</div>
        </div>
      ))}
    </div>
  )
}

function GroupedBars({ days, height = 120 }) {
  const max = Math.max(1, ...days.flatMap((d) => [d.sent, d.opens, d.clicks]))
  const h = (v) => `${Math.max(v ? 4 : 1, (v / max) * height)}px`
  return (
    <div className="bars" role="img" aria-label="Emails sent, open signals and link clicks per day">
      {days.map((d, i) => {
        const date = d.date.toLocaleDateString([], { month: 'short', day: 'numeric' })
        return (
          <div className="bar-col" key={d.key} title={`${date}: ${d.sent} sent, ${d.opens} opens, ${d.clicks} clicks`}>
            <div className="pair">
              <div className="bar sent" style={{ height: h(d.sent) }} />
              <div className="bar" style={{ height: h(d.opens) }} />
              <div className="bar click" style={{ height: h(d.clicks) }} />
            </div>
            <div className="bar-x">{i % 2 === 0 ? d.date.getDate() : ''}</div>
          </div>
        )
      })}
    </div>
  )
}

function Insights({ onUnauthorized }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await fetchInsights())
      setError('')
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    }
  }, [onUnauthorized])
  usePolling(load, 60_000, [load])

  const view = useMemo(() => {
    if (!data) return null
    const days = []
    for (let i = 13; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i)
      days.push({ key: dayKey(d), date: d, sent: 0, opens: 0, clicks: 0 })
    }
    const byDay = new Map(days.map((d) => [d.key, d]))
    data.sent.forEach((s) => { const d = byDay.get(dayKey(s)); if (d) d.sent += 1 })
    data.opens.forEach((o) => { const d = byDay.get(dayKey(o)); if (d) d.opens += 1 })
    ;(data.clicks || []).forEach((c) => { const d = byDay.get(dayKey(c)); if (d) d.clicks += 1 })

    const hours = Array.from({ length: 24 }, (_, h) => ({ h, value: 0, title: hourLabel(h) }))
    data.opens.forEach((o) => { hours[new Date(o).getHours()].value += 1 })
    const best = hours.reduce((a, b) => (b.value > a.value ? b : a), hours[0])

    const waits = data.firstOpens
      .map((f) => new Date(f.firstOpenedAt) - new Date(f.sentAt))
      .filter((n) => n >= 0)
      .sort((a, b) => a - b)
    const median = waits.length ? waits[Math.floor(waits.length / 2)] : null

    return { days, hours, best: best.value ? best : null, median, totalOpens: data.opens.length, totalSent: data.sent.length, totalClicks: (data.clicks || []).length }
  }, [data])

  if (error) return <div className="error">{error}</div>
  if (!view) return <div className="empty small">Loading…</div>

  const { stats } = data
  const cards = [
    { label: 'Open rate', value: `${stats.openRate}%`, hint: `${stats.opened} of ${stats.total} emails (all time)`, accent: true },
    { label: 'Open signals · 30 days', value: view.totalOpens, hint: `${view.totalSent} emails sent in that time` },
    { label: 'Typical time to first open', value: view.median == null ? '–' : fmtDuration(view.median), hint: 'median, last 30 days' },
    { label: 'Busiest hour', value: view.best ? hourLabel(view.best.h) : '–', hint: view.best ? `${view.best.value} open signals` : 'no opens yet' },
    { label: 'Click-through rate', value: `${stats.clickRate ?? 0}%`, hint: `${stats.clicked ?? 0} of ${stats.opened} opened emails had a link clicked`, accent: true },
    { label: 'Link clicks · 30 days', value: view.totalClicks, hint: `${stats.totalClicks ?? 0} click${stats.totalClicks === 1 ? '' : 's'} all time` },
  ]
  const topLinks = data.topLinks || []

  return (
    <>
      <div className="statcards three">
        {cards.map((c) => (
          <div className={`statcard ${c.accent ? 'accent' : ''}`} key={c.label}>
            <div className="statlabel">{c.label}</div>
            <div className="statvalue">{c.value}</div>
            <div className="stathint">{c.hint}</div>
          </div>
        ))}
      </div>

      <div className="charts">
        <div className="card chart">
          <h4>Sent, opens and link clicks · last 14 days</h4>
          <div className="legend"><span><i className="sw sent" /> Sent</span><span><i className="sw open" /> Opens</span><span><i className="sw click" /> Clicks</span></div>
          <GroupedBars days={view.days} />
        </div>

        <div className="card chart">
          <h4>When your emails get opened</h4>
          <div className="legend muted small">By hour of day, in your local time</div>
          <Bars label="Open signals by hour" height={110} data={view.hours} tick={(d) => (d.h % 6 === 0 ? hourLabel(d.h) : '')} />
        </div>
      </div>

      <div className="card chart" style={{ marginTop: 16 }}>
        <h4>Most clicked links · last 30 days</h4>
        {topLinks.length === 0 ? (
          <div className="muted small" style={{ padding: '10px 0' }}>No link clicks yet. Links in emails sent with MailPulse on are tracked automatically.</div>
        ) : (
          <ul className="toplinks">
            {topLinks.map((l) => (
              <li key={l.url}>
                <a className="grow ellipsis" href={l.url} target="_blank" rel="noopener noreferrer" title={l.url}>{l.url}</a>
                <span className="clickpill on">{l.clicks} click{l.clicks === 1 ? '' : 's'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="note">
        Based on open signals and link clicks from the last 30 days. Mail apps can preload images or links, and security scanners can click links, so treat this as a guide, not an exact count.
      </p>
    </>
  )
}


export default function MyPerformance({ onUnauthorized }) {
  return (
    <div className="card">
      <Insights onUnauthorized={onUnauthorized} />
    </div>
  )
}

