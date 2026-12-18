import React, { useEffect } from 'react';
import { SignIn, SignUp, useAuth } from '@clerk/react';
import { AnimatePresence, motion } from 'motion/react';
import { POPOVER_SPRING } from '../../../lib/motion';
import { Lock, X } from 'lucide-react';
import { BrandLogo } from '../../../components/ui/BrandLogo';
import { AuthModalMode } from '../../../types/auth.types';
import { flipverseClerkAppearance } from '../config/clerkAppearance';
import { AuthSkeleton } from './AuthSkeleton';

export interface AuthModalProps {
  isOpen: boolean;
  mode: AuthModalMode;
  onClose: () => void;
  onSwitchMode: (mode: AuthModalMode) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  mode,
  onClose,
  onSwitchMode
}) => {
  const { isLoaded } = useAuth();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const isSignIn = mode === 'signin';

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-heading"
        >

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0A1128]/20 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={POPOVER_SPRING}
            className="relative z-10 w-full max-w-[440px] rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] p-6 sm:p-8 shadow-modal my-auto"
          >

            <div className="flex items-start justify-between gap-4 pb-5 mb-6 border-b border-[#DCE3EC]">
              <div className="space-y-3">
                <BrandLogo size="md" />
                <div>
                  <h2
                    id="auth-modal-heading"
                    className="text-xl font-extrabold tracking-tight text-[#0A1128]"
                  >
                    {isSignIn ? 'Welcome back to Flipverse' : 'Create your Flipverse account'}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#5A657D]">
                    {isSignIn
                      ? 'Sign in to continue to your 3D flipbook workspace.'
                      : 'Join Flipverse to read shared books or publish interactive 3D flipbooks.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close authentication dialog"
                className="shrink-0 p-2 rounded-lg text-[#5A657D] hover:text-[#0A1128] hover:bg-[#E0E8FF] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="w-full flipverse-clerk-auth">
              {isLoaded ? (
                isSignIn ? (
                  <SignIn routing="hash" appearance={flipverseClerkAppearance} />
                ) : (
                  <SignUp
                    routing="hash"
                    appearance={flipverseClerkAppearance}
                  />
                )
              ) : (
                <AuthSkeleton mode={mode} />
              )}
            </div>

            <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#5A657D]">
              <Lock className="w-3 h-3 text-[#0145F2]" />
              <span>Protected by OAuth 2.0 &amp; Zero-Trust RBAC</span>
            </div>

            <div className="mt-6 pt-5 border-t border-[#DCE3EC] text-center text-sm text-[#5A657D]">
              {isSignIn ? (
                <p>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => onSwitchMode('signup')}
                    className="text-[#0145F2] hover:text-[#0035C0] font-medium transition-colors"
                  >
                    Sign up
                  </button>
                </p>
              ) : (
                <p>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => onSwitchMode('signin')}
                    className="text-[#0145F2] hover:text-[#0035C0] font-medium transition-colors"
                  >
                    Sign in
                  </button>
                </p>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
