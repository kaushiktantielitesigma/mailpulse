/**
 * Shared plan copy for landing, /plans, onboarding /pricing, and Settings → Plan.
 * Paid tiers are placeholders — pricing and feature packs are not finalized yet.
 */

export const PLANS = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    sub: 'forever, no card needed',
    tagline: 'Everything you need to see who opens your emails.',
    features: [
      'Open detection with ✓✓ marks in Gmail',
      'Dashboard, activity feed & timeline',
      'Contacts view',
      'Desktop & in-Gmail notifications',
      'Link click tracking (Pro feature, free during early access)',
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
    tagline: 'For people who follow up a lot. Details may change.',
    features: ['Everything in Free', 'Link click tracking', 'Email templates', 'Follow-up reminders'],
    cta: 'Coming soon',
    available: false,
  },
  {
    id: 'team',
    name: 'Team',
    price: 'TBD',
    sub: 'pricing not set yet',
    tagline: 'For teams that share outreach. Details may change.',
    features: ['Everything in Pro', 'Shared team dashboard', 'Team analytics', 'Admin controls'],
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
  ['Link click tracking (Pro)', 'early', 'soon', 'soon'],
  ['Email templates', false, 'soon', 'soon'],
  ['Follow-up reminders', false, 'soon', 'soon'],
  ['Shared team dashboard', false, false, 'soon'],
]

export const PLAN_NOTE =
  'Paid plans are not finalized yet. Free stays free for the features listed — we will share pricing when Pro and Team are ready.'
