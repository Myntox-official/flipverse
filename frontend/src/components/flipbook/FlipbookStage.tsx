import React from 'react';
import { Flipbook } from '../../types';
import { FlipbookViewer } from '../FlipbookViewer/FlipbookViewer';
import { cn } from '../../utils/cn';

export interface FlipbookStageProps {
  flipbook: Flipbook;
  className?: string;
}

export const FlipbookStage: React.FC<FlipbookStageProps> = ({
  flipbook,
  className
}) => {
  return (
    <div className={cn('relative w-full max-w-5xl mx-auto', className)}>

      <div className="relative bg-[#FFFFFF] rounded-lg overflow-hidden border border-[#DCE3EC] shadow-card h-[540px] sm:h-[640px]">
        <FlipbookViewer flipbook={flipbook} />
      </div>

      <div className="mt-4 text-center">
        <div className="inline-flex items-center gap-2 text-xs text-[#5A657D] bg-[#FFFFFF] border border-[#DCE3EC] px-4 py-1.5 rounded-lg shadow-card">
          <strong className="text-[#0A1128]">Interactive 3D Spread:</strong>
          <span>Click left/right pages or corners to turn sheets smoothly</span>
        </div>
      </div>
    </div>
  );
};
