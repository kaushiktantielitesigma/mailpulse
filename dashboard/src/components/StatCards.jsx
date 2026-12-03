export default function StatCards({ stats }) {
  const items = [
    { label: 'Emails tracked', value: stats?.total, hint: `${stats?.sentLast7d ?? 0} in the last 7 days` },
    { label: 'Opens detected', value: stats?.opened, hint: `${stats?.openedLast24h ?? 0} in the last 24h`, accent: true },
    { label: 'Open rate', value: stats ? `${stats.openRate}%` : undefined, hint: 'approximate' },
    { label: 'Not opened yet', value: stats?.unopened, hint: 'still waiting' },
  ]
  return (
    <div className="statcards">
      {items.map((s) => (
        <div className={`statcard ${s.accent ? 'accent' : ''}`} key={s.label}>
          <div className="statlabel">{s.label}</div>
          <div className="statvalue">{s.value ?? '–'}</div>
          <div className="stathint">{s.hint}</div>
        </div>
      ))}
    </div>
  )
}
