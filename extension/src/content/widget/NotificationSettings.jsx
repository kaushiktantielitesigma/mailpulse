import { useEffect, useState } from 'react'
import { DEFAULT_PREFS, getPrefs, savePrefs } from '../../shared/notifPrefs.js'
import Logo from '../../shared/Logo.jsx'

export default function NotificationSettings({ onClose, welcome }) {
  const [prefs, setPrefs] = useState(DEFAULT_PREFS)
  const set = (key, value) => setPrefs((p) => ({ ...p, [key]: value }))

  useEffect(() => {
    getPrefs().then(setPrefs)
  }, [])

  const save = async () => {
    await savePrefs(prefs)
    onClose()
  }

  return (
    <div className="scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Notification settings" onClick={(e) => e.stopPropagation()}>
        <button className="modal-x" onClick={onClose} aria-label="Close">✕</button>

        <div className="modal-brand"><Logo width={26} color="#0f766e" /> MailPulse</div>
        {welcome && (
          <div className="welcome">
            🎉 You're all set! Compose an email in Gmail. The <b>MailPulse</b> switch sits next to <b>Send</b>.
          </div>
        )}
        <h2>Track engagement insights in real time</h2>
        <div className="modal-sub">Get notifications when your emails…</div>

        <div className="opts">
          <label className="opt">
            <input type="checkbox" checked={prefs.firstOpen} onChange={(e) => set('firstOpen', e.target.checked)} />
            <span>are opened for the <b>first time</b></span>
          </label>

          <label className="opt">
            <input type="checkbox" checked={prefs.notOpened} onChange={(e) => set('notOpened', e.target.checked)} />
            <span>have <b>not been opened</b> in</span>
            <select value={prefs.notOpenedHours} disabled={!prefs.notOpened} onChange={(e) => set('notOpenedHours', Number(e.target.value))}>
              {[6, 12, 24, 48, 72].map((h) => (<option key={h} value={h}>{h}h</option>))}
            </select>
          </label>

          <label className="opt">
            <input type="checkbox" checked={prefs.multipleOpens} onChange={(e) => set('multipleOpens', e.target.checked)} />
            <span>are opened <b>multiple times</b> (3+ signals)</span>
          </label>

          <label className="opt">
            <input type="checkbox" checked={prefs.reopened} onChange={(e) => set('reopened', e.target.checked)} />
            <span>are <b>reopened</b> after a long period (24h+)</span>
          </label>

          <label className="opt">
            <input type="checkbox" checked={prefs.linkClicks} onChange={(e) => set('linkClicks', e.target.checked)} />
            <span>have a <b>link clicked</b> for the first time</span>
          </label>
          <label className="opt off">
            <input type="checkbox" disabled />
            <span>receive a <b>reply</b></span>
            <em>Soon</em>
          </label>
        </div>

        <div className="modal-note">“Open” notifications are approximate: they fire when the email’s tracking image is requested.</div>
        <button className="save" onClick={save}>Save configuration</button>
      </div>
    </div>
  )
}
