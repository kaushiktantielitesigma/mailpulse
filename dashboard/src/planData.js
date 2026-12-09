/**
 * Shared plan copy for landing, /plans, onboarding /pricing, and Settings → Plan.
 * Free = open yes/no. Pro = who opened, how many times, when, + link click tracking.
 */

export const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    sub: 'forever, no card needed',
    tagline: 'Know when an email was opened — free forever.',
    features: [
      'Open detection (opened / not opened)',
      '✓✓ marks in Gmail when opened',
      'Dashboard & email list',
      'Contacts view',
      'Desktop & in-Gmail notifications',
      'Per-email tracking switch',
    ],
    cta: 'Start for free',
    available: true,
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 'TBD',
    sub: 'pricing not set yet',
    tagline: 'See who opened, how often, and which links they clicked.',
    features: [
      'Everything in Free',
      'Who opened each email',
      'Open counts & full timeline',
      'Link click tracking',
      'Click counts & top links',
    ],
    cta: 'Coming soon',
    available: false,
  },
  {
    id: 'team',
    name: 'Team',
    price: 'TBD',
    sub: 'pricing not set yet',
    tagline: 'Pro for shared outreach teams. Details may change.',
    features: [
      'Everything in Pro',
      'Shared team dashboard',
      'Team analytics',
      'Admin controls',
    ],
    cta: 'Coming soon',
    available: false,
  },
]

export const COMPARE = [
  ['Open detection (opened / not)', true, true, true],
  ['✓ / ✓✓ marks in Gmail', true, true, true],
  ['Who opened', false, true, true],
  ['Open counts & timeline', false, true, true],
  ['Dashboard & contacts', true, true, true],
  ['Notifications', true, true, true],
  ['Link click tracking', false, true, true],
  ['Click insights & top links', false, true, true],
  ['Shared team dashboard', false, false, 'soon'],
  ['Team analytics', false, false, 'soon'],
  ['Admin controls', false, false, 'soon'],
]

export const PLAN_NOTE =
  'Free shows whether an email was opened. Pro unlocks who opened, how many times, and link click tracking. Pro and Team pricing will be announced when ready.'
