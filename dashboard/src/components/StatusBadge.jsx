// Same two-stroke check as the Gmail sent-list mark: one tick for Sent, two for Open detected.
const CHECK = 'M1.8 4.3 4.8 9.4 11.4 1.8'

const Check = ({ double }) => (
  <svg
    width={double ? 20 : 13}
    height="11"
    viewBox={double ? '0 0 21 11' : '0 0 13.6 11'}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={CHECK} />
    {double && <path d={CHECK} transform="translate(7.2 0)" />}
  </svg>
)

export default function StatusBadge({ status }) {
  return status === 'opened' ? (
    <span className="badge opened"><Check double /> Open detected</span>
  ) : (
    <span className="badge sent"><Check /> Sent</span>
  )
}
