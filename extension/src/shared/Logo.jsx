/** Glossy MailPulse envelope — public asset at extension root */
function logoUrl() {
  try {
    return chrome.runtime.getURL('mailpulse-logo.png')
  } catch {
    return '/mailpulse-logo.png'
  }
}

export default function Logo({ width = 28, className = '', rounded = true }) {
  const size = width
  return (
    <img
      src={logoUrl()}
      alt=""
      width={size}
      height={size}
      className={className}
      draggable={false}
      style={{
        display: 'block',
        width: size,
        height: size,
        objectFit: 'contain',
        borderRadius: rounded ? Math.round(size * 0.22) : 0,
        flex: 'none',
      }}
      aria-hidden="true"
    />
  )
}
