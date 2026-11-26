import React, { useState } from 'react';
import { UploadCloud, SlidersHorizontal, QrCode, CheckCircle2, Layers, Shield } from 'lucide-react';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { ScrollReveal } from '../../../components/motion/ScrollReveal';
import { cn } from '../../../utils/cn';

const STEPS = [
  {
    step: '01',
    title: 'Upload Any PDF',
    description:
      'Drag, drop, or replace PDFs in seconds with sharp vector text extraction and dual-page 3D spreads.',
    icon: UploadCloud,
    previewTitle: 'PDF Conversion Stage',
    previewSubtitle: 'Instant 60 FPS WebGL & CSS spread pipeline',
    bullets: ['Client-side PDF validation & page thumbnails', 'Encrypted Supabase asset storage', 'Preserves searchable text & dimensions']
  },
  {
    step: '02',
    title: 'Customize in Flipverse Studio',
    description:
      'Style backgrounds, logos, controls, audio, passcodes, lead forms, and 6 interactive hotspot types.',
    icon: SlidersHorizontal,
    previewTitle: 'Flipverse Editor Studio',
    previewSubtitle: 'Style · Settings · Interactive Hotspots',
    bullets: ['Brand logo placement, custom TOC & ambient audio', 'Draggable Link, Image, Text, Video, Audio & Web hotspots', 'Passcode gate & configurable lead-capture triggers']
  },
  {
    step: '03',
    title: 'Distribute & Govern',
    description:
      'Share via scannable QR codes and /s/:token links or manage team roles inside Enterprise organizations.',
    icon: QrCode,
    previewTitle: 'Zero-Login Distribution & RBAC',
    previewSubtitle: 'Live telemetry · Enterprise org controls',
    bullets: ['Public, Unlisted, or Passcode-protected /s/:token links', 'Real-time views, share limits & CSV lead exports', 'Single-admin Enterprise teams with Viewer & Editor roles']
  }
] as const;

export const HowItWorksSection: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const current = STEPS[activeIndex];
  const ActiveIcon = current.icon;

  return (
    <SectionContainer
      id="how-it-works"
      className="bg-[#FFFFFF] border-b border-slate-200/80 py-20 lg:py-28"
      badge={
        <Badge variant="primary" size="sm">
          3-Step Publishing Flow
        </Badge>
      }
      title="From Static PDF to Protected 3D Publication in Minutes"
      description="No desktop plugins or complex hosting required. Upload once, customize in Flipverse Studio, and distribute cleanly."
    >
      <ScrollReveal>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-5 space-y-3" role="tablist" aria-label="How Flipverse works">
            {STEPS.map(({ step, title, description, icon: Icon }, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={step}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveIndex(idx)}
                  className={cn(
                    'w-full text-left rounded-lg p-5 border transition-all duration-200 flex items-start gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                    isSelected
                      ? 'bg-[#EEF3FF] border-[#0145F2] shadow-[0_8px_30px_rgb(15,23,42,0.05)]'
                      : 'bg-[#FFFFFF] border-slate-200/80 hover:border-[#0145F2]/30 hover:bg-[#EDF1F5]/50'
                  )}
                >
                  <div
                    className={cn(
                      'w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                      isSelected ? 'bg-[#0145F2] text-[#FFFFFF]' : 'bg-[#EDF1F5] text-[#0145F2]'
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#0145F2]">{step}</span>
                      <h3 className="text-base font-extrabold text-[#0F172A]">{title}</h3>
                    </div>
                    <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">{description}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-6 sm:p-8 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200/80">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-lg bg-[#0145F2] text-[#FFFFFF] flex items-center justify-center">
                    <ActiveIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm sm:text-base font-extrabold text-[#0F172A]">
                      {current.previewTitle}
                    </div>
                    <div className="text-xs text-[#64748B]">{current.previewSubtitle}</div>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-lg bg-[#FFFFFF] border border-slate-200/80 font-mono text-xs font-bold text-[#0145F2] tabular-nums">
                  STEP {current.step}
                </span>
              </div>

              <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg p-5 space-y-3">
                {current.bullets.map((bullet) => (
                  <div key={bullet} className="flex items-start gap-2.5 text-sm text-[#0F172A]">
                    <CheckCircle2 className="w-4 h-4 text-[#0145F2] shrink-0 mt-0.5" />
                    <span>{bullet}</span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg bg-[#FFFFFF] border border-slate-200/80 p-3">
                  <UploadCloud className="w-4 h-4 text-[#0145F2] mx-auto mb-1" />
                  <span className="text-[11px] font-bold text-[#0F172A] block">Vector Sharp</span>
                </div>
                <div className="rounded-lg bg-[#FFFFFF] border border-slate-200/80 p-3">
                  <Layers className="w-4 h-4 text-[#0145F2] mx-auto mb-1" />
                  <span className="text-[11px] font-bold text-[#0F172A] block">Studio Hotspots</span>
                </div>
                <div className="rounded-lg bg-[#FFFFFF] border border-slate-200/80 p-3">
                  <Shield className="w-4 h-4 text-[#0145F2] mx-auto mb-1" />
                  <span className="text-[11px] font-bold text-[#0F172A] block">RLS Protected</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </ScrollReveal>
    </SectionContainer>
  );
};
