import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BookOpen, ChevronLeft, ChevronRight, Lock, QrCode, Sparkles } from 'lucide-react';
import type { Flipbook } from '../../../types';

export interface HeroInteractivePreviewProps {
  featuredFlipbook?: Flipbook | null;
}

const PREVIEW_SPREADS = [
  {
    id: 'cover-physics',
    leftLabel: 'Cover & 3D Physics',
    rightLabel: 'Table of Contents',
    badge: '60 FPS Spread',
    leftTitle: '2026 Product Lookbook',
    leftSubtitle: 'Vector sharp · 0ms turn lag',
    rightRows: ['01 · Brand Overview', '02 · Interactive Lookbook', '03 · Spec Matrix']
  },
  {
    id: 'hotspots-toc',
    leftLabel: 'Clickable Hotspots',
    rightLabel: 'Embedded Video & Links',
    badge: '6 Overlay Types',
    leftTitle: 'Interactive Page Canvas',
    leftSubtitle: 'Link · Image · Text · Video · Audio · Web',
    rightRows: ['CTA Link Hotspot', 'Product Zoom Lightbox', 'Inline Audio Clip']
  },
  {
    id: 'qr-analytics',
    leftLabel: 'QR Distribution',
    rightLabel: 'Reader Telemetry',
    badge: '/s/:token',
    leftTitle: 'Zero-Login Reading Room',
    leftSubtitle: 'Passcode lock · RLS protected',
    rightRows: ['1,248 Verified Reads', 'Avg Read Depth: 91%', 'Lead Gate Unlocked']
  }
] as const;

export const HeroInteractivePreview: React.FC<HeroInteractivePreviewProps> = ({
  featuredFlipbook = null
}) => {
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }, []);

  const previewTitle = featuredFlipbook?.title || 'Interactive 3D Publication Preview';
  const coverImage = featuredFlipbook?.thumbnailUrl || featuredFlipbook?.pages?.[0]?.imageUrl;
  const activeSpread = PREVIEW_SPREADS[spreadIndex];

  const handlePrev = () => {
    setSpreadIndex((i) => (i - 1 + PREVIEW_SPREADS.length) % PREVIEW_SPREADS.length);
  };

  const handleNext = () => {
    setSpreadIndex((i) => (i + 1) % PREVIEW_SPREADS.length);
  };

  return (
    <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[#0F172A] truncate">
              {previewTitle}
            </div>
            <div className="text-[11px] text-[#64748B] tabular-nums">
              Spread {spreadIndex + 1} / {PREVIEW_SPREADS.length} · Interactive 3D Stage
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label="Previous preview spread"
            onClick={handlePrev}
            className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg bg-[#FFFFFF] border border-slate-200/80 text-[#0F172A] hover:border-[#0145F2] hover:text-[#0145F2] flex items-center justify-center transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Next preview spread"
            onClick={handleNext}
            className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] rounded-lg bg-[#FFFFFF] border border-slate-200/80 text-[#0F172A] hover:border-[#0145F2] hover:text-[#0145F2] flex items-center justify-center transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        onClick={handleNext}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleNext();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            handlePrev();
          }
        }}
        aria-label="Interactive 3D preview spread. Press left or right arrow keys to flip pages."
        className="[perspective:1200px] cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2 rounded-lg"
      >
        <motion.div
          key={activeSpread.id}
          initial={reducedMotion ? false : { rotateY: -8, opacity: 0.85 }}
          animate={{ rotateY: 0, opacity: 1 }}
          transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 24 }}
          className="grid grid-cols-2 rounded-lg overflow-hidden border border-slate-200/80 bg-[#FFFFFF] shadow-[0_8px_30px_rgb(15,23,42,0.06)] min-h-[168px]"
        >
          <div className="p-4 border-r border-slate-200/80 flex flex-col justify-between bg-gradient-to-l from-[#EDF1F5]/60 to-[#FFFFFF]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#0145F2] tabular-nums">
                Page {spreadIndex * 2 + 1}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-[#EEF3FF] text-[#0145F2] text-[9px] font-bold">
                {activeSpread.badge}
              </span>
            </div>

            {coverImage && spreadIndex === 0 ? (
              <img
                src={coverImage}
                alt={previewTitle}
                className="w-full h-24 object-cover rounded-lg border border-slate-200/80 my-2"
              />
            ) : (
              <div className="my-3 space-y-1.5">
                <div className="text-xs font-extrabold text-[#0F172A]">{activeSpread.leftTitle}</div>
                <div className="text-[11px] text-[#64748B] leading-snug">{activeSpread.leftSubtitle}</div>
                {spreadIndex === 2 && (
                  <div className="pt-1 flex items-center gap-2 text-[10px] font-bold text-[#0145F2]">
                    <QrCode className="w-4 h-4" />
                    <Lock className="w-3.5 h-3.5" />
                    <span>Zero-Login Ready</span>
                  </div>
                )}
              </div>
            )}

            <span className="text-[11px] font-bold text-[#0F172A]">{activeSpread.leftLabel}</span>
          </div>

          <div className="p-4 relative flex flex-col justify-between bg-gradient-to-r from-[#EDF1F5]/45 to-[#FFFFFF]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] tabular-nums">
                Page {spreadIndex * 2 + 2}
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0145F2] group-hover:translate-x-0.5 transition-transform">
                <Sparkles className="w-3 h-3" />
                Flip →
              </span>
            </div>

            <div className="my-3 rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-2.5 space-y-1.5">
              {activeSpread.rightRows.map((row) => (
                <div
                  key={row}
                  className="px-2 py-1 rounded-lg bg-[#FFFFFF] border border-slate-200/60 text-[10px] font-semibold text-[#0F172A] truncate"
                >
                  {row}
                </div>
              ))}
            </div>

            <span className="text-[11px] font-bold text-[#0F172A]">{activeSpread.rightLabel}</span>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
