export const APP_ROUTES = {
  HOME: '/',
  DASHBOARD: '/dashboard',
  READ: '/read/',
  SHARED: '/s/',
  ACCOUNT: '/account',
  PRICING: '/pricing',
  BILLING: '/billing',
  BILLING_SUCCESS: '/billing/success',
  SIGN_IN: '/sign-in',
  SIGN_UP: '/sign-up'
} as const;

export const USER_ROLES = {
  VIEWER: 'viewer',
  EDITOR: 'editor',
  ADMIN: 'admin'
} as const;
