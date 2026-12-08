import { useId } from 'react'

/** MailPulse brand mark — composed icon + wordmark (works on light & dark UIs) */

const ICON = '/logo/mailpulse-logo.png'
const FULL_LIGHT = '/logo/mailpulse-full.png'
const FULL_DARK = '/logo/mailpulse-full-on-dark.png'

const SIZES = {
  sm: { icon: 28, text: 1.05 },
  md: { icon: 34, text: 1.2 },
  lg: { icon: 44, text: 1.45 },
}

/**
 * @param {'full' | 'icon'} variant
 * @param {'sm' | 'md' | 'lg'} size
 * @param {'light' | 'dark'} tone  dark = white “Mail” for navy sidebar / plans header
 * @param {boolean} composed  CSS wordmark (default true for full) — no white-box PNGs
 */
export default function BrandLogo({
  variant = 'icon',
  size = 'md',
  tone = 'light',
  composed = true,
  className = '',
  alt = 'MailPulse',
}) {
  const gid = useId().replace(/:/g, '')

  if (variant === 'icon') {
    return (
      <img
        src={ICON}
        alt={alt}
        className={`brand-logo brand-logo-icon brand-logo-${size}${className ? ` ${className}` : ''}`}
        draggable={false}
      />
    )
  }

  if (!composed) {
    const src = tone === 'dark' ? FULL_DARK : FULL_LIGHT
    return (
      <img
        src={src}
        alt={alt}
        className={`brand-logo brand-logo-full brand-logo-${size} brand-logo-${tone}${className ? ` ${className}` : ''}`}
        draggable={false}
      />
    )
  }

  const s = SIZES[size] || SIZES.md
  return (
    <span
      className={`mp-logo mp-logo-${size} mp-logo-${tone}${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={alt}
    >
      <img src={ICON} alt="" className="mp-logo-mark" width={s.icon} height={s.icon} draggable={false} />
      <span className="mp-logo-word" style={{ fontSize: `${s.text}rem` }}>
        <span className="mp-mail">Mail</span>
        <span className="mp-pulse">Pulse</span>
        <svg className="mp-swoosh" viewBox="0 0 120 8" aria-hidden="true" preserveAspectRatio="none">
          <defs>
            <linearGradient id={`mp-sw-${gid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#f97316" />
            </linearGradient>
          </defs>
          <path
            d="M2 5.5 C 28 1.5, 55 1.5, 78 4.2 C 95 6.2, 110 6.8, 118 4.5"
            fill="none"
            stroke={`url(#mp-sw-${gid})`}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    </span>
  )
}
