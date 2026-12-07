/** Shared MailPulse logos from /public/logo */

const FULL = '/logo/main_logo.png'
const ICON = '/logo/favicon.png'

/**
 * @param {'full' | 'icon'} variant  full = wordmark (dark bg baked in); icon = mark only
 * @param {'sm' | 'md' | 'lg'} size
 */
export default function BrandLogo({ variant = 'icon', size = 'md', className = '', alt = 'MailPulse' }) {
  const src = variant === 'full' ? FULL : ICON
  return (
    <img
      src={src}
      alt={alt}
      className={`brand-logo brand-logo-${variant} brand-logo-${size}${className ? ` ${className}` : ''}`}
      draggable={false}
    />
  )
}
