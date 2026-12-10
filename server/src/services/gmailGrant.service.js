import { seal, open } from './secretBox.service.js'
import { revoke } from './gmail.service.js'

export const EMPTY_GMAIL_SEND = { email: null, refreshTokenEnc: null, connectedAt: null, mode: null }

/**
 * Stores a Gmail sending grant on a User document (not saved here). A previous token for ANOTHER Google account is
 * revoked; one for the same account is not, because Google ties tokens of one account + client to the same grant.
 */
export async function applyGmailGrant(user, { email, refreshToken, mode }) {
  const previous = user.gmailSend?.refreshTokenEnc
  const previousEmail = user.gmailSend?.email
  user.gmailSend = { email, refreshTokenEnc: seal(refreshToken), connectedAt: new Date(), mode }
  if (previous && previousEmail && previousEmail !== email) {
    try {
      await revoke(open(previous))
    } catch {
      /* unreadable old token: nothing to revoke */
    }
  }
}
