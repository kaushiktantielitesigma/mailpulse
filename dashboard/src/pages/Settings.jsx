import { useEffect, useState } from 'react'
import { navigate } from '../router.js'
import { getAuth } from '../services/api.js'
import { getExtensionSettings, setExtensionSettings } from '../services/extensionBridge.js'
import { getUiPrefs, setUiPrefs } from '../uiPrefs.js'
import { COMPARE, PLANS } from '../planData.js'

const HOURS = [6, 12, 24, 48, 72]
const DEFAULT_PREFS = { firstOpen: true, notOpened: false, notOpenedHours: 24, multipleOpens: false, reopened: false, linkClicks: true }
const TABS = [
  ['gmail', 'Gmail'],
  ['notifications', 'Notifications'],
  ['account', 'Account'],
  ['plan', 'Plan'],
]

const PlanCell = ({ v }) =>
  v === true ? <span className="yes">✓</span>
    : v === 'soon' ? <span className="soon">Soon</span>
    : v === 'early' ? <span className="yes" title="Free during early access">✓ <em className="soon">early access</em></span>
    : <span className="no">–</span>

function AppearRow({ label, hint, checked, disabled, onChange, preview, extra, dim }) {
  return (
    <div className={`appear-row${dim ? ' off' : ''}`}>
      <span className="switch">
        <input type="checkbox" checked={checked} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.checked)} />
        <span className="slider" />
      </span>
      <div className="toggle-copy">
        <span className="toggle-title">
          <b>{label}</b>
          {extra}
        </span>
        {hint && <span className="hint">{hint}</span>}
      </div>
      <div className="gpreview" aria-hidden="true">{preview}</div>
    </div>
  )
}

function ComposePreview({ on }) {
  return (
    <span className={`gp-pill${on ? ' on' : ''}`}>
      <span>✓✓</span> MailPulse <i />
    </span>
  )
}

function MarksPreview() {
  return (
    <span className="gp-row">
      <span className="gp-checks">✓✓</span>
      <span>Proposal <em>· 2 clicks</em></span>
    </span>
  )
}

function ButtonPreview() {
  return (
    <span className="gp-fab">
      <img src="/logo/mailpulse-logo.png" alt="" width={28} height={28} />
    </span>
  )
}

function NoteCard({ title, line, tone = 'open' }) {
  return (
    <span className={`gp-card ${tone}`}>
      <i />
      <span>
        <b>{title}</b>
        <span>{line}</span>
      </span>
    </span>
  )
}

export default function Settings({ tab = 'gmail' }) {
  const [ui, setUi] = useState(getUiPrefs)
  const [ext, setExt] = useState(null)
  const [looking, setLooking] = useState(true)

  useEffect(() => {
    let gone = false
    getExtensionSettings().then((data) => {
      if (gone) return
      setLooking(false)
      if (data) {
        setExt({
          trackByDefault: data.trackByDefault !== false,
          showWidget: data.showWidget !== false,
          showComposeToggle: data.showComposeToggle !== false,
          showSentMarks: data.showSentMarks !== false,
          showGmailToast: data.showGmailToast !== false,
          notifPrefs: { ...DEFAULT_PREFS, ...data.notifPrefs },
        })
      }
    })
    return () => { gone = true }
  }, [])

  const setUiFlag = (key, value) => setUi(setUiPrefs({ [key]: value }))

  const saveExt = async (patch) => {
    const prev = ext
    setExt((current) => ({ ...current, ...patch, notifPrefs: patch.notifPrefs || current.notifPrefs }))
    const saved = await setExtensionSettings(patch)
    if (!saved) setExt(prev)
    else {
      setExt({
        trackByDefault: saved.trackByDefault !== false,
        showWidget: saved.showWidget !== false,
        showComposeToggle: saved.showComposeToggle !== false,
        showSentMarks: saved.showSentMarks !== false,
        showGmailToast: saved.showGmailToast !== false,
        notifPrefs: { ...DEFAULT_PREFS, ...saved.notifPrefs },
      })
    }
  }

  const setPref = (key, value) => saveExt({ notifPrefs: { ...ext.notifPrefs, [key]: value } })
  const locked = looking || !ext
  const on = (key) => !!ext && ext[key] !== false
  const dim = (checked) => !!ext && !checked
  const section = TABS.some(([id]) => id === tab) ? tab : 'gmail'
  const currentPlan = getAuth()?.plan || 'free'

  return (
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        {TABS.map(([id, label]) => (
          <a
            key={id}
            href={id === 'gmail' ? '/settings' : `/settings/${id}`}
            className={`${section === id ? 'active' : ''}${id === 'plan' ? ' plan-link' : ''}`}
            aria-current={section === id ? 'page' : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return
              e.preventDefault()
              navigate(id === 'gmail' ? '/settings' : `/settings/${id}`)
            }}
          >
            {label}
            {id === 'plan' && <span className="plan-chip">{currentPlan === 'free' ? 'Free' : currentPlan}</span>}
          </a>
        ))}
      </nav>

      {section === 'gmail' && (
        <section className="appear">
          <h2>What MailPulse shows in Gmail</h2>
          <p className="muted small">Turn a row off to hide that piece inside Gmail. The preview on the right is what the switch controls.</p>
          {looking && <p className="muted small">Checking the extension…</p>}
          {!looking && !ext && <p className="note">The MailPulse extension is not active on this page, so these switches cannot change Gmail yet. Reload the extension, then refresh.</p>}
          <AppearRow
            label="Compose window: MailPulse switch"
            hint="One switch next to Send in Gmail. Off hides it; new emails then follow the start setting."
            checked={on('showComposeToggle')}
            disabled={locked}
            dim={dim(on('showComposeToggle'))}
            onChange={(v) => saveExt({ showComposeToggle: v })}
            extra={(
              <label className="compose-start">
                Start
                <select
                  aria-label="New emails start tracked or off"
                  value={on('trackByDefault') ? 'on' : 'off'}
                  disabled={locked}
                  onChange={(e) => saveExt({ trackByDefault: e.target.value === 'on' })}
                >
                  <option value="on">tracked</option>
                  <option value="off">off</option>
                </select>
              </label>
            )}
            preview={<ComposePreview on={on('showComposeToggle') ? on('trackByDefault') : false} />}
          />
          <AppearRow
            label="Sent folder: open marks"
            hint="The ✓ and blue ✓✓, plus the click count, on each tracked row in Sent."
            checked={on('showSentMarks')}
            disabled={locked}
            dim={dim(on('showSentMarks'))}
            onChange={(v) => saveExt({ showSentMarks: v })}
            preview={<MarksPreview />}
          />
          <AppearRow
            label="Floating MailPulse button"
            hint="The button in the corner of Gmail that opens your latest activity."
            checked={on('showWidget')}
            disabled={locked}
            dim={dim(on('showWidget'))}
            onChange={(v) => saveExt({ showWidget: v })}
            preview={<ButtonPreview />}
          />
          <AppearRow
            label="Open alert inside Gmail"
            hint="The small card that appears in Gmail when an open or a first click is detected."
            checked={on('showGmailToast')}
            disabled={locked}
            dim={dim(on('showGmailToast'))}
            onChange={(v) => saveExt({ showGmailToast: v })}
            preview={<NoteCard title="Open detected" line="alex may have opened “Proposal”" />}
          />
        </section>
      )}

      {section === 'notifications' && (
        <section className="appear">
          <h2>What Chrome tells you about an email</h2>
          <p className="muted small">These are the desktop alerts, not something drawn inside the email. Each one fires once per email.</p>
          {!looking && !ext && <p className="note">Reload the MailPulse extension, then refresh this page, to change these.</p>}
          <AppearRow
            label="First open"
            hint="When an email’s tracking image is requested for the first time."
            checked={!!ext?.notifPrefs.firstOpen}
            disabled={locked}
            dim={!!ext && !ext.notifPrefs.firstOpen}
            onChange={(v) => setPref('firstOpen', v)}
            preview={<NoteCard title="Open detected" line="alex may have opened “Proposal”" />}
          />
          <AppearRow
            label="Not opened yet"
            hint="When no open has been detected after the time you choose."
            checked={!!ext?.notifPrefs.notOpened}
            disabled={locked}
            dim={!!ext && !ext.notifPrefs.notOpened}
            onChange={(v) => setPref('notOpened', v)}
            extra={(
              <select
                aria-label="Hours before a not-opened notification"
                value={ext?.notifPrefs.notOpenedHours ?? 24}
                disabled={locked || !ext?.notifPrefs.notOpened}
                onChange={(e) => setPref('notOpenedHours', Number(e.target.value))}
              >
                {HOURS.map((h) => <option key={h} value={h}>{h}h</option>)}
              </select>
            )}
            preview={<NoteCard tone="wait" title="Not opened yet" line="No open after 24h" />}
          />
          <AppearRow
            label="Opened several times"
            hint="When the same email reaches 3 open signals."
            checked={!!ext?.notifPrefs.multipleOpens}
            disabled={locked}
            dim={!!ext && !ext.notifPrefs.multipleOpens}
            onChange={(v) => setPref('multipleOpens', v)}
            preview={<NoteCard title="Opened multiple times" line="3 open signals" />}
          />
          <AppearRow
            label="Opened again after a long gap"
            hint="When an email is opened again more than 24 hours later."
            checked={!!ext?.notifPrefs.reopened}
            disabled={locked}
            dim={!!ext && !ext.notifPrefs.reopened}
            onChange={(v) => setPref('reopened', v)}
            preview={<NoteCard title="Opened again" line="Reopened after 24h" />}
          />
          <AppearRow
            label="First link click"
            hint="When a tracked link in the email is clicked for the first time."
            checked={!!ext?.notifPrefs.linkClicks}
            disabled={locked}
            dim={!!ext && !ext.notifPrefs.linkClicks}
            onChange={(v) => setPref('linkClicks', v)}
            preview={<NoteCard tone="click" title="Link clicked" line="First click in “Proposal”" />}
          />
        </section>
      )}

      {section === 'account' && (
        <section className="appear">
          <h2>This browser</h2>
          <p className="muted small">These do not change anything inside Gmail.</p>
          <AppearRow
            label="Ask before signing out"
            hint="Shows a confirmation so a mis-click does not end your session."
            checked={ui.confirmSignOut}
            dim={!ui.confirmSignOut}
            onChange={(v) => setUiFlag('confirmSignOut', v)}
            preview={<NoteCard tone="account" title="Sign out?" line="Confirm before leaving" />}
          />
          <AppearRow
            label="Show the open-signal note"
            hint="The reminder at the top of each dashboard page."
            checked={ui.showSignalNote}
            dim={!ui.showSignalNote}
            onChange={(v) => setUiFlag('showSignalNote', v)}
            preview={<span className="gp-note">Open detected is approximate</span>}
          />
        </section>
      )}

      {section === 'plan' && (
        <section className="appear plan-settings">
          <h2>Your plan</h2>
          <p className="muted small">
            You are on the Free plan. Paid plans are on the way and are not required for the features below.{' '}
            <a href="/plans" onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return
              e.preventDefault()
              navigate('/plans')
            }}>Open full plans page</a>
          </p>
          <div className="plans">
            {PLANS.map((p) => {
              const mine = p.id === currentPlan
              return (
                <div key={p.id} className={`plan ${mine || p.available ? 'featured' : 'muted-plan'}${mine ? ' current' : ''}`}>
                  <div className="ribbon">{mine ? 'Your plan' : p.available ? 'Available now' : 'Soon'}</div>
                  <h3>{p.name}</h3>
                  <div className="price">{p.price}</div>
                  <div className="price-sub">{p.sub}</div>
                  <p className="tagline">{p.tagline}</p>
                  <button type="button" className={`btn ${mine ? 'black' : 'ghost'} wide`} disabled>
                    {mine ? 'Current plan' : p.cta}
                  </button>
                  <ul>
                    {p.features.map((f) => {
                      const live = p.available || f.startsWith('Everything in')
                      return (
                        <li key={f} className={live ? '' : 'planned'}>
                          <span className={live ? 'yes' : 'no'}>{live ? '✓' : '○'}</span> {f}
                          {!live && <em className="soon">planned</em>}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )
            })}
          </div>
          <h2 className="mk-h2">Compare plans</h2>
          <div className="compare">
            <table>
              <thead><tr><th>Feature</th><th>Free</th><th>Pro</th><th>Team</th></tr></thead>
              <tbody>
                {COMPARE.map(([name, ...cells]) => (
                  <tr key={name}><td>{name}</td>{cells.map((c, i) => (<td key={i} className="c"><PlanCell v={c} /></td>))}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
