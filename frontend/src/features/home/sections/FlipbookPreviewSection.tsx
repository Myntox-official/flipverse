import React from 'react';
import { Flipbook } from '../../../types';
import { FlipbookStage } from '../../../components/flipbook/FlipbookStage';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { ScrollReveal } from '../../../components/motion/ScrollReveal';
import { Badge } from '../../../components/ui/Badge';
import { Sparkles } from 'lucide-react';

export interface FlipbookPreviewSectionProps {
  flipbook?: Flipbook | null;
}

export const FlipbookPreviewSection: React.FC<FlipbookPreviewSectionProps> = ({ flipbook }) => {
  if (!flipbook) return null;

  return (
    <SectionContainer
      id="preview"
      className="pt-4 pb-20 sm:pb-28 bg-[#EDF1F5]"
      badge={
        <Badge
          variant="primary"
          size="sm"
          icon={<Sparkles className="w-3.5 h-3.5 text-[#0145F2]" />}
        >
          Live Interactive Engine Preview
        </Badge>
      }
      title="Experience the 3D Reading Physics"
      description="Click or drag corners to flip through pages with realistic curve deformation, shadows, and acoustic sounds."
    >
      <ScrollReveal delayMs={90}>
        <FlipbookStage flipbook={flipbook} />
      </ScrollReveal>
    </SectionContainer>
  );
};
