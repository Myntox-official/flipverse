export const APP_ROUTES = {
  HOME: '/',
  DASHBOARD: '/dashboard',
  READ: '/read/',
  SHARED: '/s/',
  ACCOUNT: '/account',
  PRICING: '/pricing',
  BILLING: '/billing',
  BILLING_SUCCESS: '/billing/success',
  INVITE_ACCEPT: '/invite/accept',
  SIGN_IN: '/sign-in',
  SIGN_UP: '/sign-up',
  ERROR_AUTH: '/error/auth',
  ERROR_FORBIDDEN: '/error/forbidden',
  MAINTENANCE: '/maintenance'
} as const;

export const USER_ROLES = {
  VIEWER: 'viewer',
  EDITOR: 'editor',
  ADMIN: 'admin'
} as const;
