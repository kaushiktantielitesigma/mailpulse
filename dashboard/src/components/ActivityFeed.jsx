import Avatar from './Avatar.jsx'
import { firstRecipient, recipientInfo, timeAgo } from '../utils.js'

export default function ActivityFeed({ items, onSelect }) {
  return (
    <div className="card feed">
      <h3>Latest activity</h3>
      {items.length === 0 && <div className="empty small">No opens detected yet.</div>}
      <ul>
        {items.map((a) => {
          const r = recipientInfo(a.recipient, a.recipientName)
          return (
          <li key={a.id} onClick={() => onSelect?.(a)}>
            <Avatar name={(a.recipientName || firstRecipient(a.recipient)) || a.subject} size={30} />
            <div className="grow">
              <div>
                {r.multiple ? (
                  <>Your email to <b>{r.first}</b> +{r.others} was opened</>
                ) : (
                  <><b>{r.first || 'Someone'}</b> opened your email</>
                )}
              </div>
              <div className="muted small ellipsis">{a.subject || '(no subject)'}</div>
            </div>
            <div className="muted small right">
              {timeAgo(a.lastOpenedAt)}
              {a.openCount > 1 && <div>{a.openCount} opens</div>}
            </div>
          </li>
          )
        })}
      </ul>
    </div>
  )
}
