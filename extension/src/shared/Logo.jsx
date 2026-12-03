import { CHECK, CHECK_SHIFT } from './mark.js'

/** Product mark: two equal checks. White on the green launcher, teal beside “MailPulse”. */
export default function Logo({ width = 22, color = '#fff' }) {
  const height = Math.round((width * 11) / 21)
  const stroke = { fill: 'none', stroke: color, strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' }
  return (
    <svg width={width} height={height} viewBox="0 0 21 11" aria-hidden="true" style={{ display: 'block' }}>
      <path d={CHECK} {...stroke} />
      <path d={CHECK} transform={`translate(${CHECK_SHIFT} 0)`} {...stroke} />
    </svg>
  )
}
