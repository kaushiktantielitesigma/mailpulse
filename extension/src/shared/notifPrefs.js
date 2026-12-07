// What the user wants to be notified about. Only events MailPulse can really detect are offered.
export const DEFAULT_PREFS = {
  firstOpen: true, // an email is opened for the first time
  notOpened: false, // an email has not been opened after N hours
  notOpenedHours: 24,
  multipleOpens: false, // 3+ open signals (off by default — re-opens should not spam)
  reopened: false, // opened again after 24h+ (off by default)
  linkClicks: true, // a recipient clicked a link in the email
}

export async function getPrefs() {
  const { notifPrefs } = await chrome.storage.local.get('notifPrefs')
  return { ...DEFAULT_PREFS, ...(notifPrefs || {}) }
}

export const savePrefs = (prefs) => chrome.storage.local.set({ notifPrefs: prefs })
