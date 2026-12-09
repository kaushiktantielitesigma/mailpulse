/**
 * Shared plan copy for landing, /plans, onboarding /pricing, and Settings → Plan.
 * Pricing for Pro/Team is not finalized yet — feature split is:
 * Free = open tracking; Pro = + link click tracking.
 */

export const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    sub: 'forever, no card needed',
    tagline: 'See who opens your emails — free forever.',
    features: [
      'Open detection with ✓✓ marks in Gmail',
      'Dashboard, activity feed & timeline',
      'Contacts view',
      'Desktop & in-Gmail notifications',
      'Per-email tracking switch',
      'No ads or signature added to your emails',
    ],
    cta: 'Start for free',
    available: true,
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 'TBD',
    sub: 'pricing not set yet',
    tagline: 'Open tracking plus link click tracking. Price coming soon.',
    features: [
      'Everything in Free',
      'Link click tracking',
      'Click counts on tracked emails',
      'Top links & click insights',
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
  ['Email open detection', true, true, true],
  ['✓ / ✓✓ marks in Gmail', true, true, true],
  ['Dashboard, activity & timeline', true, true, true],
  ['Contacts view', true, true, true],
  ['Notifications', true, true, true],
  ['Link click tracking', false, true, true],
  ['Click insights & top links', false, true, true],
  ['Shared team dashboard', false, false, 'soon'],
  ['Team analytics', false, false, 'soon'],
  ['Admin controls', false, false, 'soon'],
]

export const PLAN_NOTE =
  'Link click tracking is a Pro feature. Free keeps open detection forever. Pro and Team pricing will be announced when ready.'
