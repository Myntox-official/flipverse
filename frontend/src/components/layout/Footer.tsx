import React from 'react';
import { ShieldCheck, ArrowUpRight } from 'lucide-react';
import { useAccessControl } from '../../hooks/useAccessControl';
import { BrandLogo } from '../ui/BrandLogo';

export interface FooterProps {
  onNavigate?: (view: 'landing' | 'dashboard' | 'pricing' | 'billing' | 'account') => void;
  onOpenAuth?: (mode: 'signin' | 'signup') => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate, onOpenAuth }) => {
  const { isSignedIn } = useAccessControl();

  const linkClass =
    'text-[#475569] hover:text-[#0145F2] transition rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2';

  return (
    <footer className="bg-[#FFFFFF] text-[#475569] text-xs py-14 px-4 sm:px-6 lg:px-10 xl:px-12 border-t border-slate-200/80">
      <div className="max-w-[1440px] mx-auto space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-10">
          <div className="lg:col-span-2 space-y-4">
            <BrandLogo size="md" onClick={onNavigate ? () => onNavigate('landing') : undefined} />
            <p className="text-[#475569] leading-relaxed max-w-md text-xs sm:text-sm">
              3D interactive flipbook maker and zero-trust digital publication platform. Turn static PDFs into tactile magazines, manuals, and QR-ready reading rooms.
            </p>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Explore</div>
            <ul className="space-y-2.5">
              <li>
                <a href="#showcase" className={`${linkClass} inline-flex items-center gap-1`}>
                  Live Showcase <ArrowUpRight className="w-3 h-3" />
                </a>
              </li>
              <li>
                <a href="#features" className={linkClass}>
                  Platform Features
                </a>
              </li>
              <li>
                <a href="#how-it-works" className={linkClass}>
                  How It Works
                </a>
              </li>
              <li>
                <a href="#pricing" className={linkClass}>
                  Pricing Plans
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Security &amp; Trust</div>
            <ul className="space-y-2.5">
              <li>
                <a href="#security" className={linkClass}>
                  Role-Based Access
                </a>
              </li>
              <li>
                <a href="#features" className={linkClass}>
                  Passcode &amp; Print Locks
                </a>
              </li>
              <li>
                <a href="#faq" className={linkClass}>
                  Privacy &amp; Compliance FAQ
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Account</div>
            <ul className="space-y-2.5">
              {isSignedIn ? (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('dashboard')}
                      className={linkClass}
                    >
                      Workspace Dashboard
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('billing')}
                      className={linkClass}
                    >
                      Billing &amp; Plan
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onNavigate?.('account')}
                      className={linkClass}
                    >
                      Account &amp; Privacy
                    </button>
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenAuth?.('signin')}
                      className={linkClass}
                    >
                      Sign In
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => onOpenAuth?.('signup')}
                      className={linkClass}
                    >
                      Create Free Account
                    </button>
                  </li>
                  <li>
                    <a href="#pricing" className={linkClass}>
                      Compare Plans
                    </a>
                  </li>
                </>
              )}
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[#64748B]">
          <div>© {new Date().getFullYear()} Flipverse. All rights reserved.</div>
          <div className="inline-flex items-center gap-2 font-semibold text-[#0F172A]">
            <ShieldCheck className="w-4 h-4 text-[#0145F2]" />
            <span>Zero-Trust Access &amp; Signed Asset Delivery</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
