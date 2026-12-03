import { useEffect, useRef } from 'react'

const RAW_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
// Placeholder values count as "not configured" (button stays hidden).
export const GOOGLE_CLIENT_ID = RAW_ID.startsWith('replace_with') ? '' : RAW_ID

/** "Continue with Google" (Google Identity Services). Renders nothing unless VITE_GOOGLE_CLIENT_ID is set. */
export default function GoogleButton({ onCredential, onError }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !ref.current) return
    const render = () => {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (res) => onCredential(res.credential),
      })
      window.google.accounts.id.renderButton(ref.current, {
        theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', width: 320,
      })
    }
    if (window.google?.accounts?.id) return render()

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = render
    script.onerror = () => onError?.('Could not load Google sign-in')
    document.head.appendChild(script)
  }, [onCredential, onError])

  if (!GOOGLE_CLIENT_ID) return null
  return <div ref={ref} className="google-btn" />
}
