import React from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, Lock, Sparkles, FileText, BookOpen } from 'lucide-react';
import { BrandLogo } from '../../../components/ui/BrandLogo';

export interface AuthLayoutProps {
  title: string;
  subtitle: string;
  onBackHome: () => void;
  footerSwitch?: React.ReactNode;
  children: React.ReactNode;
}

const TRUST_HIGHLIGHTS = [
  'Publish in under 10 seconds',
  'Zero-trust private sharing',
  'Interactive hotspots & analytics'
] as const;

export const AuthLayout: React.FC<AuthLayoutProps> = ({
  title,
  subtitle,
  onBackHome,
  footerSwitch,
  children
}) => {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#EDF1F5] text-[#0A1128] selection:bg-[#E0E8FF] selection:text-[#0145F2]">

      <section className="relative w-full lg:w-[52%] min-h-screen flex flex-col justify-between px-5 py-8 sm:px-10 lg:px-14 bg-[#FFFFFF]">

        <header className="relative z-10 flex flex-col items-center gap-3 lg:flex-row lg:items-center lg:justify-between">
          <BrandLogo size="md" onClick={onBackHome} />
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#5A657D] hover:text-[#0145F2] px-2.5 py-1.5 rounded-lg hover:bg-[#E0E8FF] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>
        </header>

        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-[420px] mx-auto my-8 sm:my-12"
        >
          <div className="mb-6 text-center lg:text-left">
            <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0A1128]">
              {title}
            </h1>
            <p className="mt-1.5 text-sm text-[#5A657D] leading-relaxed">
              {subtitle}
            </p>
          </div>

          <div className="w-full flipverse-clerk-auth rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] p-5 sm:p-6 shadow-card">
            {children}
          </div>

          <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#5A657D]">
            <Lock className="w-3 h-3 text-[#0145F2]" />
            <span>Protected by OAuth 2.0 &amp; Zero-Trust RBAC</span>
          </div>

          {footerSwitch && (
            <div className="mt-5 pt-4 border-t border-[#DCE3EC] text-center text-sm text-[#5A657D]">
              {footerSwitch}
            </div>
          )}
        </motion.main>

        <footer className="relative z-10 flex items-center justify-center lg:justify-between gap-4 text-xs text-[#5A657D]">
          <span>© {new Date().getFullYear()} Flipverse</span>
          <div className="flex items-center gap-4">
            <a href="#terms" onClick={(e) => e.preventDefault()} className="hover:text-[#0145F2] transition-colors">
              Terms of Service
            </a>
            <a href="#privacy" onClick={(e) => e.preventDefault()} className="hover:text-[#0145F2] transition-colors">
              Privacy Policy
            </a>
          </div>
        </footer>
      </section>

      <aside className="hidden lg:flex lg:w-[48%] relative overflow-hidden bg-[#EDF1F5] border-l border-[#DCE3EC] flex-col items-center justify-center p-12 xl:p-16">

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              'linear-gradient(to right, #DCE3EC 1px, transparent 1px), linear-gradient(to bottom, #DCE3EC 1px, transparent 1px)',
            backgroundSize: '40px 40px'
          }}
        />

        <div className="relative z-10 w-full max-w-lg space-y-8">

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 px-3 py-1.5 text-xs font-medium text-[#0145F2]">
              <Sparkles className="w-3.5 h-3.5" />
              Instant 3D Page Turn
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 px-3 py-1.5 text-xs font-medium text-[#0145F2]">
              <Lock className="w-3.5 h-3.5" />
              Passcode Protected
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 px-3 py-1.5 text-xs font-medium text-[#0145F2]">
              <FileText className="w-3.5 h-3.5" />
              100 MB PDFs
            </span>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="relative rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] p-6 shadow-card"
          >

            <div className="flex items-center justify-between pb-4 mb-5 border-b border-[#DCE3EC]">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-lg bg-[#DCE3EC]" />
                <span className="w-2.5 h-2.5 rounded-lg bg-[#E0E8FF]" />
                <span className="w-2.5 h-2.5 rounded-lg bg-[#0145F2]" />
              </div>
              <div className="px-3 py-1 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] text-[11px] font-medium text-[#5A657D]">
                flipverse.app/view/annual-lookbook
              </div>
              <BookOpen className="w-4 h-4 text-[#0145F2]" />
            </div>

            <div
              className="relative grid grid-cols-2 rounded-lg overflow-hidden border border-[#DCE3EC] bg-[#FFFFFF] shadow-card"
              style={{ perspective: '1400px' }}
            >

              <div className="relative p-5 bg-[#0145F2] text-[#FFFFFF] min-h-[210px] flex flex-col justify-between">
                <span className="inline-flex w-fit items-center rounded-lg bg-[#FFFFFF]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FFFFFF]">
                  2026 Edition
                </span>
                <div>
                  <p className="text-[11px] font-medium text-[#E0E8FF]">Interactive Lookbook</p>
                  <h3 className="text-lg font-extrabold tracking-tight leading-snug mt-0.5 text-[#FFFFFF]">
                    Design Beyond Static PDFs
                  </h3>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#E0E8FF] pt-3 border-t border-[#FFFFFF]/20">
                  <span>Spread 02–03</span>
                  <span className="font-semibold text-[#FFFFFF]">60 FPS Physics</span>
                </div>
              </div>

              <div className="relative p-5 bg-[#FFFFFF] min-h-[210px] flex flex-col justify-between border-l border-[#DCE3EC]">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#0145F2]">
                      Chapter 01
                    </span>
                    <span className="w-2 h-2 rounded-lg bg-[#0145F2]" />
                  </div>
                  <div className="h-3 w-4/5 rounded-lg bg-[#0A1128]" />
                  <div className="h-2 w-full rounded-lg bg-[#EDF1F5]" />
                  <div className="h-2 w-11/12 rounded-lg bg-[#EDF1F5]" />
                  <div className="h-2 w-3/4 rounded-lg bg-[#EDF1F5]" />
                </div>

                <div className="mt-4 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] p-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-semibold text-[#5A657D]">Avg. Read Time</p>
                    <p className="text-sm font-extrabold text-[#0A1128]">4m 38s</p>
                  </div>
                  <div className="flex items-end gap-1 h-7">
                    <span className="w-1.5 h-3 rounded-lg bg-[#E0E8FF]" />
                    <span className="w-1.5 h-5 rounded-lg bg-[#0145F2]/40" />
                    <span className="w-1.5 h-4 rounded-lg bg-[#0145F2]/70" />
                    <span className="w-1.5 h-7 rounded-lg bg-[#0145F2]" />
                  </div>
                </div>

                <div
                  aria-hidden="true"
                  className="absolute bottom-0 right-0 w-7 h-7 bg-[#E0E8FF] border-t border-l border-[#DCE3EC] rounded-lg"
                />
              </div>
            </div>
          </motion.div>

          <div className="rounded-lg bg-[#FFFFFF] border border-[#DCE3EC] p-5 shadow-card">
            <ul className="space-y-3">
              {TRUST_HIGHLIGHTS.map((item) => (
                <li key={item} className="flex items-center gap-3 text-sm font-medium text-[#0A1128]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0145F2]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
};
