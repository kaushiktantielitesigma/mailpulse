import { createRoot } from 'react-dom/client'
import Widget from './Widget.jsx'
import css from './widget.css?inline'

/** Renders the floating widget inside a Shadow DOM so Gmail's CSS cannot affect it (and vice versa). */
export function mountWidget() {
  if (document.getElementById('mailpulse-root')) return
  const host = document.createElement('div')
  host.id = 'mailpulse-root'
  document.documentElement.appendChild(host)

  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = css
  const mountPoint = document.createElement('div')
  shadow.append(style, mountPoint)

  createRoot(mountPoint).render(<Widget />)
}
