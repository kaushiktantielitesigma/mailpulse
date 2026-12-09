import { recipientInfo } from './format.js'

/** "<name> opened your email" – or, for multi-recipient emails, an honest wording. */
export default function OpenLine({ item, maybe = false }) {
  const r = recipientInfo(item.recipient, item.recipientName)
  if (r.multiple) {
    return (
      <>
        Your email to <b>{r.first}</b> +{r.others} {maybe ? 'may have been' : 'was'} opened
      </>
    )
  }
  return (
    <>
      <b>{r.first || 'Someone'}</b> {maybe ? 'may have opened' : 'opened'} your email
    </>
  )
}

/** "<name> clicked a link in your email" – same honesty rules as OpenLine. */
export function ClickLine({ item, maybe = false }) {
  const r = recipientInfo(item.recipient, item.recipientName)
  if (r.multiple) {
    return (
      <>
        A link in your email to <b>{r.first}</b> +{r.others} {maybe ? 'may have been' : 'was'} clicked
      </>
    )
  }
  return (
    <>
      <b>{r.first || 'Someone'}</b> {maybe ? 'may have clicked' : 'clicked'} a link in your email
    </>
  )
}
