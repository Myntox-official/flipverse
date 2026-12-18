import type { ComponentProps } from 'react';
import type { SignIn } from '@clerk/react';

type ClerkAppearance = NonNullable<ComponentProps<typeof SignIn>['appearance']>;

export const flipverseClerkAppearance: ClerkAppearance = {
  variables: {
    colorPrimary: '#0145F2',
    colorPrimaryForeground: '#FFFFFF',
    colorForeground: '#0A1128',
    colorMuted: '#EDF1F5',
    colorMutedForeground: '#5A657D',
    colorBackground: '#FFFFFF',
    colorInput: '#FFFFFF',
    colorInputForeground: '#0A1128',
    colorBorder: '#DCE3EC',
    colorRing: 'rgba(1, 69, 242, 0.14)',
    colorShadow: 'rgba(10, 17, 40, 0.04)',
    colorDanger: '#BE123C',
    borderRadius: '0.375rem',
    fontFamily: "'DM Sans', system-ui, -apple-system, sans-serif"
  },
  options: {
    elevation: 'flush',
    socialButtonsPlacement: 'top',
    socialButtonsVariant: 'blockButton',
    unsafe_disableDevelopmentModeWarnings: true
  },
  elements: {
    rootBox: 'w-full',
    cardBox: '!shadow-none !border-0 !bg-transparent w-full max-w-none',
    card: '!shadow-none !border-0 !bg-transparent !p-0 w-full gap-4',
    header: 'hidden',
    headerTitle: 'hidden',
    headerSubtitle: 'hidden',
    main: 'gap-4',
    socialButtonsRoot: 'gap-2.5',
    socialButtons: 'gap-2.5',
    socialButtonsBlockButton:
      'w-full h-11 !rounded-lg !border !border-[#DCE3EC] !bg-[#FFFFFF] hover:!bg-[#EDF1F5] hover:!border-[#0145F2]/35 !text-[#0A1128] font-semibold !shadow-none transition-all',
    socialButtonsBlockButtonText: 'text-sm font-semibold text-[#0A1128]',
    socialButtonsProviderIcon: 'w-4 h-4',
    dividerRow: 'my-1',
    dividerLine: 'bg-[#DCE3EC]',
    dividerText: 'text-xs font-medium text-[#5A657D] px-3',
    form: 'gap-3.5',
    formFieldRow: 'gap-3',
    formFieldLabelRow: 'mb-1',
    formFieldLabel: 'text-xs font-semibold text-[#0A1128] tracking-tight',
    formFieldHintText: 'text-[11px] font-medium text-[#5A657D]',
    formFieldInput:
      'h-11 w-full !rounded-lg !border !border-[#DCE3EC] !bg-[#FFFFFF] px-3.5 text-sm text-[#0A1128] placeholder:text-[#5A657D]/75 !shadow-none !outline-none focus:!border-[#0145F2] focus:!ring-2 focus:!ring-[#0145F2]/15 transition-colors',
    formFieldInputShowPasswordButton: 'text-[#5A657D] hover:text-[#0A1128]',
    formFieldAction: 'text-xs font-semibold text-[#0145F2] hover:text-[#0035C0]',
    formButtonPrimary:
      'w-full h-11 !rounded-lg !bg-[#0145F2] hover:!bg-[#0035C0] active:scale-[0.99] !text-[#FFFFFF] text-sm font-semibold !shadow-none transition-all !border-0',
    formButtonPrimaryIcon: 'hidden',
    formButtonReset: 'text-xs font-semibold text-[#0145F2] hover:text-[#0035C0]',
    formFieldErrorText:
      'mt-1.5 text-xs font-medium bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3] rounded-lg px-2.5 py-1.5',
    alert: 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3] rounded-lg px-3.5 py-2.5 text-xs font-medium',
    alertText: 'text-[#BE123C] text-xs font-medium',
    identityPreview: '!rounded-lg !border !border-[#DCE3EC] !bg-[#EDF1F5] px-3.5 py-2.5 !shadow-none',
    identityPreviewText: 'text-sm font-medium text-[#0A1128]',
    identityPreviewEditButton: 'text-xs font-semibold text-[#0145F2] hover:text-[#0035C0]',
    otpCodeFieldInput:
      'h-11 !rounded-lg !border !border-[#DCE3EC] !bg-[#FFFFFF] text-[#0A1128] !shadow-none focus:!border-[#0145F2] focus:!ring-2 focus:!ring-[#0145F2]/15',
    formResendCodeLink: 'text-xs font-semibold text-[#0145F2] hover:text-[#0035C0]',
    footer: '!hidden',
    footerAction: '!hidden',
    footerPages: '!hidden'
  }
};

export const flipverseClerkLocalization = {
  dividerText: 'or continue with email'
};
