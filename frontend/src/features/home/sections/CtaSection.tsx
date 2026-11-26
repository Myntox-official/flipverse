import React from 'react';
import { ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';
import { ScrollReveal } from '../../../components/motion/ScrollReveal';

export interface CtaSectionProps {
  onOpenDashboard: () => void;
  onOpenPricing: () => void;
}

export const CtaSection: React.FC<CtaSectionProps> = ({
  onOpenDashboard,
  onOpenPricing
}) => {
  return (
    <section className="py-16 sm:py-24 bg-[#EDF1F5] px-4 sm:px-6 lg:px-10 xl:px-12">
      <ScrollReveal className="max-w-[1440px] mx-auto">
        <div className="bg-[#0145F2] text-[#FFFFFF] rounded-lg p-8 sm:p-14 lg:p-16 shadow-[0_8px_30px_rgb(15,23,42,0.08)] relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-lg bg-[#FFFFFF]/10 blur-2xl"
          />

          <div className="relative z-10 max-w-3xl mx-auto text-center space-y-6">
            <div className="inline-flex items-center gap-2 bg-[#FFFFFF]/15 border border-[#FFFFFF]/25 text-[#FFFFFF] text-xs font-bold px-4 py-1.5 rounded-lg">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Instant 3D Conversion • Secure QR Distribution</span>
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight text-[#FFFFFF]">
              Turn Your Next PDF into an Interactive 3D Publication
            </h2>

            <p className="text-[#EEF3FF] text-sm sm:text-base max-w-xl mx-auto leading-relaxed">
              Publish public showcases or domain-locked team links in seconds—with zero viewer logins required and full engagement analytics.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex items-center gap-2 px-6 py-3 min-h-11 rounded-lg bg-[#FFFFFF] hover:bg-[#EEF3FF] text-[#0145F2] text-sm font-extrabold shadow-card transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0145F2]"
              >
                <span>Create a Flipbook</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center px-6 py-3 min-h-11 rounded-lg bg-[#0037C8] hover:bg-[#002CA3] border border-[#FFFFFF]/30 text-[#FFFFFF] text-sm font-bold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFFFF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0145F2]"
              >
                View Plans &amp; Quotas
              </button>
            </div>

            <div className="pt-2 flex items-center justify-center gap-2 text-xs text-[#EEF3FF]">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>No credit card required • Protected sharing included</span>
            </div>
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
};
