import { useEffect, useRef } from 'react'

const RAW_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
// Placeholder values count as "not configured" (button stays hidden).
export const GOOGLE_CLIENT_ID = RAW_ID.startsWith('replace_with') ? '' : RAW_ID

/** Google Identity Services button. Renders nothing unless VITE_GOOGLE_CLIENT_ID is set. */
export default function GoogleButton({ onCredential, onError, text = 'continue_with', disabled = false }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !ref.current || disabled) return
    const render = () => {
      if (!ref.current) return
      ref.current.innerHTML = ''
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (res) => onCredential(res.credential),
      })
      window.google.accounts.id.renderButton(ref.current, {
        theme: 'outline', size: 'large', text, shape: 'pill', width: 320,
      })
    }
    if (window.google?.accounts?.id) return render()

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = render
    script.onerror = () => onError?.('Could not load Google sign-in')
    document.head.appendChild(script)
  }, [onCredential, onError, text, disabled])

  if (!GOOGLE_CLIENT_ID) return null
  return <div ref={ref} className={`google-btn${disabled ? ' busy' : ''}`} aria-busy={disabled || undefined} />
}
