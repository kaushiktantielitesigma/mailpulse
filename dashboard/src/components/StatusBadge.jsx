const Check = ({ double }) => (
  <svg width={double ? 16 : 12} height="11" viewBox="0 0 18 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1.5 6.5l3.2 3.2L11 2" />
    {double && <path d="M7 9.2l.5.5L16 2" />}
  </svg>
)

export default function StatusBadge({ status }) {
  return status === 'opened' ? (
    <span className="badge opened"><Check double /> Open detected</span>
  ) : (
    <span className="badge sent"><Check /> Sent</span>
  )
}
