import React, { useState } from 'react';
import {
  BookOpen,
  QrCode,
  ShieldCheck,
  Sparkles,
  BarChart3,
  Lock,
  Link2,
  KeyRound,
  Printer,
  CalendarClock,
  MousePointerClick
} from 'lucide-react';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { StaggerReveal } from '../../../components/motion/StaggerReveal';
import { FEATURES_DATA } from '../data/features.data';
import { cn } from '../../../utils/cn';

const ICON_MAP = {
  book: BookOpen,
  qr: QrCode,
  shield: ShieldCheck,
  sparkles: Sparkles,
  barChart: BarChart3,
  layers: BookOpen
};

const PREVIEW_MODES: Array<{ id: 'Magazine' | 'Book' | 'Slider'; hint: string }> = [
  { id: 'Magazine', hint: 'Dual-page curl & acoustic page snap' },
  { id: 'Book', hint: 'Hardcover spine elevation & depth shadow' },
  { id: 'Slider', hint: 'Crisp single-frame mobile swipe deck' }
];

const HOTSPOT_TYPES: Array<{ id: string; detail: string }> = [
  { id: 'Link', detail: 'Outbound CTA & deep page links' },
  { id: 'Image', detail: 'Hi-res lightbox zoom galleries' },
  { id: 'Video', detail: 'Inline MP4 & stream embeds' },
  { id: 'Audio', detail: 'Narrated spread audio clips' },
  { id: 'Text', detail: 'Tooltip callouts & specs' },
  { id: 'AI', detail: 'Instant section Q&A assistant' }
];

const SECURITY_CONTROLS = [
  { id: 'passcode', label: 'Passcode Gate', icon: KeyRound },
  { id: 'expiry', label: 'Expiry & Views', icon: CalendarClock },
  { id: 'print-lock', label: 'Print & Download Lock', icon: Printer }
] as const;

export const FeaturesSection: React.FC = () => {
  const [selectedMode, setSelectedMode] = useState<'Magazine' | 'Book' | 'Slider'>('Magazine');
  const [selectedHotspot, setSelectedHotspot] = useState<string>('Link');
  const [activeLock, setActiveLock] = useState<string>('passcode');

  const activeModeMeta = PREVIEW_MODES.find((m) => m.id === selectedMode) || PREVIEW_MODES[0];
  const activeHotspotMeta = HOTSPOT_TYPES.find((h) => h.id === selectedHotspot) || HOTSPOT_TYPES[0];

  return (
    <SectionContainer
      id="features"
      className="bg-[#EDF1F5] border-y border-slate-200/80 py-20 lg:py-28"
      badge={
        <Badge variant="primary" size="sm">
          Platform Capabilities
        </Badge>
      }
      title="Everything Needed to Publish & Protect Interactive Books"
      description="Engineered with tactile 3D rendering, frictionless QR distribution, and strict access governance—built cleanly on one unified platform."
    >
      <StaggerReveal
        staggerMs={75}
        durationMs={660}
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-5 sm:gap-6 items-stretch"
        getItemClassName={(index) => {
          const item = FEATURES_DATA[index];
          if (!item) return 'h-full lg:col-span-2';
          if (item.span === 'wide') return 'h-full md:col-span-1 lg:col-span-3';
          if (index === FEATURES_DATA.length - 1) return 'h-full md:col-span-2 lg:col-span-2';
          return 'h-full md:col-span-1 lg:col-span-2';
        }}
      >
        {FEATURES_DATA.map((feature) => {
          const IconComponent = ICON_MAP[feature.iconName] || BookOpen;

          return (
            <article
              key={feature.id}
              className="group h-full bg-[#FFFFFF] rounded-lg p-6 sm:p-8 border border-slate-200/80 shadow-[0_8px_30px_rgb(15,23,42,0.05)] hover:border-[#0145F2]/35 hover:shadow-[0_14px_34px_rgba(1,69,242,0.08)] transition-all duration-300 flex flex-col justify-between gap-6"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="w-11 h-11 rounded-lg flex items-center justify-center bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] shrink-0 transition-transform duration-300 group-hover:scale-105">
                    <IconComponent className="w-5 h-5" />
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#0145F2] bg-[#EEF3FF] border border-[#D6E2FF] px-3 py-1 rounded-lg whitespace-nowrap">
                    {feature.badge}
                  </span>
                </div>

                <div className="space-y-2">
                  <h3 className="text-lg sm:text-xl font-extrabold text-[#0F172A] group-hover:text-[#0145F2] transition-colors">
                    {feature.title}
                  </h3>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    {feature.description}
                  </p>
                </div>
              </div>

              {feature.id === '3d-page-turn' && (
                <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-3.5 space-y-2.5 text-xs text-[#0F172A]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Page effect preview mode">
                      {PREVIEW_MODES.map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setSelectedMode(mode.id)}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                            selectedMode === mode.id
                              ? 'bg-[#0145F2] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] text-[#475569] border border-slate-200/80 hover:text-[#0F172A]'
                          )}
                        >
                          {mode.id}
                        </button>
                      ))}
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-slate-200/80 text-[11px] font-bold text-[#0145F2] tabular-nums shrink-0">
                      60 FPS
                    </span>
                  </div>
                  <div className="text-[11px] text-[#475569] font-medium flex items-center justify-between gap-2 pt-0.5">
                    <span className="truncate">{activeModeMeta.hint}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#0145F2] shrink-0">
                      WebGL / CSS 3D
                    </span>
                  </div>
                </div>
              )}

              {feature.id === 'qr-link-sharing' && (
                <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-3.5 space-y-2.5 text-xs text-[#0F172A]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#0F172A] bg-[#FFFFFF] border border-slate-200/80 px-2.5 py-1 rounded-lg truncate">
                      <Link2 className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
                      /s/:token
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[11px] font-bold text-[#0145F2] shrink-0">
                      <Lock className="w-3 h-3" />
                      No Login Needed
                    </span>
                  </div>
                  <div className="text-[11px] text-[#475569] font-medium flex items-center justify-between gap-2">
                    <span className="truncate">Vector QR SVG + custom short link</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F172A] shrink-0">
                      Instant Open
                    </span>
                  </div>
                </div>
              )}

              {feature.id === 'passcode-protection' && (
                <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {SECURITY_CONTROLS.map((ctrl) => {
                      const CtrlIcon = ctrl.icon;
                      const isSelected = activeLock === ctrl.id;
                      return (
                        <button
                          key={ctrl.id}
                          type="button"
                          onClick={() => setActiveLock(ctrl.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                            isSelected
                              ? 'bg-[#0145F2] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border border-slate-200/80 text-[#0F172A] hover:border-[#0145F2]/40'
                          )}
                        >
                          <CtrlIcon className={cn('w-3 h-3 shrink-0', isSelected ? 'text-[#FFFFFF]' : 'text-[#0145F2]')} />
                          <span>{ctrl.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="text-[11px] text-[#475569] font-medium">
                    Server-verified tokens with instant link revocation.
                  </div>
                </div>
              )}

              {feature.id === 'hotspots-ai-reader' && (
                <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {HOTSPOT_TYPES.map((item) => {
                      const isSelected = selectedHotspot === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedHotspot(item.id)}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[10px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                            isSelected
                              ? 'bg-[#0145F2] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border border-slate-200/80 text-[#0145F2] hover:bg-[#EEF3FF]'
                          )}
                        >
                          {item.id}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[#475569] font-medium">
                    <MousePointerClick className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
                    <span className="truncate">{activeHotspotMeta.detail}</span>
                  </div>
                </div>
              )}

              {feature.id === 'reader-telemetry' && (
                <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-end gap-1.5 h-7">
                      {[38, 62, 48, 82, 100, 74].map((h, i) => (
                        <span
                          key={i}
                          style={{ height: `${h}%` }}
                          className={cn(
                            'w-2 rounded-sm transition-all',
                            i >= 4 ? 'bg-[#0145F2]' : 'bg-[#0145F2]/45'
                          )}
                        />
                      ))}
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-slate-200/80 text-[11px] font-bold text-[#0145F2] shrink-0">
                      Real-Time Stream
                    </span>
                  </div>
                  <div className="text-[11px] text-[#475569] font-medium truncate">
                    Page dwell · Active share links · Device split
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </StaggerReveal>
    </SectionContainer>
  );
};
