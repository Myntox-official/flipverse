import React from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Compass,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  UserCheck
} from 'lucide-react';
import type { Flipbook } from '../../../types';
import { Badge } from '../../../components/ui/Badge';
import { UploadDropzone } from '../../../components/flipbook/UploadDropzone';
import type { ConversionProgress } from '../../../services/pdfService';
import { HeroInteractivePreview } from './HeroInteractivePreview';

export interface HeroSectionProps {
  onFileSelect: (file: File) => void;
  onPrimaryCtaClick?: () => void;
  onExploreShowcaseClick?: () => void;
  onOpenPricing?: () => void;
  featuredFlipbook?: Flipbook | null;
  isConverting?: boolean;
  progress?: ConversionProgress | null;
  error?: string | null;
  isSignedIn?: boolean;
  canGenerate?: boolean;
  quotaBlockedReason?: string | null;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  onFileSelect,
  onPrimaryCtaClick,
  onExploreShowcaseClick,
  onOpenPricing,
  featuredFlipbook = null,
  isConverting = false,
  progress = null,
  error = null,
  isSignedIn = false,
  canGenerate = true,
  quotaBlockedReason = null
}) => {
  const handleExplore = () => {
    if (onExploreShowcaseClick) {
      onExploreShowcaseClick();
      return;
    }
    const target = document.getElementById('showcase') || document.getElementById('bookshelf');
    target?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative overflow-hidden pt-10 pb-16 sm:pt-14 sm:pb-20 lg:pt-20 lg:pb-28 bg-[#EDF1F5]"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-50 [background-image:radial-gradient(#CBD5E1_1px,transparent_1px)] [background-size:24px_24px]"
      />
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            className="lg:col-span-6 space-y-6 text-left"
          >
            <Badge
              variant="primary"
              size="md"
              icon={<Sparkles className="w-3.5 h-3.5 text-[#0145F2]" />}
              className="px-4 py-1.5 bg-[#EEF3FF] border border-[#D6E2FF]"
            >
              3D Digital Publishing &amp; Zero-Login Sharing
            </Badge>

            <h1
              id="hero-heading"
              className="font-display text-4xl sm:text-5xl xl:text-[56px] font-extrabold text-[#0F172A] tracking-tight leading-[1.08]"
            >
              Turn Static PDFs into{' '}
              <span className="text-[#0145F2]">Tactile 3D Flipbooks</span>
            </h1>

            <p className="text-base sm:text-lg text-[#475569] max-w-2xl leading-relaxed">
              Convert PDFs into responsive 3D reading rooms in seconds, then share via scannable QR codes, lead-capture gates, or domain-locked embeds—with zero viewer signup required.
            </p>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={onPrimaryCtaClick}
                className="min-h-11 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] active:bg-[#002CA3] active:scale-[0.98] text-[#FFFFFF] text-sm font-bold shadow-[0_8px_30px_rgb(15,23,42,0.08)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#EDF1F5]"
              >
                <span>Create a Flipbook</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleExplore}
                className="min-h-11 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#FFFFFF] hover:bg-[#EEF3FF] active:scale-[0.98] border border-slate-200/80 hover:border-[#0145F2]/40 text-[#0F172A] text-sm font-bold shadow-[0_8px_30px_rgb(15,23,42,0.05)] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#EDF1F5]"
              >
                <Compass className="w-4 h-4 text-[#0145F2]" />
                <span>Explore Live Showcase</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-xs font-bold">
                <UserCheck className="w-3.5 h-3.5" />
                Zero-Login 3D Reader
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-xs font-bold">
                <QrCode className="w-3.5 h-3.5" />
                Interactive Hotspots &amp; QR
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] text-xs font-bold">
                <Lock className="w-3.5 h-3.5" />
                Passcode &amp; RLS Protected
              </span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: 'easeOut' }}
            className="lg:col-span-6"
          >
            <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-lg p-5 sm:p-6 shadow-[0_8px_30px_rgb(15,23,42,0.05)] space-y-5">
              <HeroInteractivePreview featuredFlipbook={featuredFlipbook} />

              {isSignedIn && !canGenerate ? (
                <div className="rounded-lg border border-[#D6E2FF] bg-[#EEF3FF] p-5 text-center space-y-3">
                  <div className="w-10 h-10 rounded-lg bg-[#FFFFFF] text-[#0145F2] flex items-center justify-center mx-auto border border-[#D6E2FF]">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[#0F172A]">
                      {quotaBlockedReason || 'Upgrade your plan to generate more ebooks'}
                    </p>
                    <p className="text-xs text-[#475569]">
                      Your existing flipbooks remain available anytime in your workspace.
                    </p>
                  </div>
                  {onOpenPricing && (
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="min-h-11 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold transition"
                    >
                      <span>View Plans &amp; Upgrade</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <UploadDropzone
                  onFileSelect={onFileSelect}
                  isConverting={isConverting}
                  progress={progress}
                  error={error}
                  className="max-w-none"
                />
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-[#64748B]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0145F2]" />
                <span>Zero watermark on Standard &amp; Enterprise · Searchable vector text · Instant 3D preview</span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
