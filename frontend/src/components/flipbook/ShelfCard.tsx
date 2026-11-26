import React from 'react';
import { BookOpen, Lock } from 'lucide-react';
import { Flipbook } from '../../types';
import { cn } from '../../utils/cn';

export interface ShelfCardProps {
  flipbook: Flipbook;
  onSelect: (flipbook: Flipbook) => void;
  lightSurface?: boolean;
  className?: string;
}

export const ShelfCard: React.FC<ShelfCardProps> = ({
  flipbook,
  onSelect,
  className
}) => {
  const coverUrl = flipbook.thumbnailUrl || flipbook.pages[0]?.imageUrl;
  const isProtected = flipbook.status === 'password';

  return (
    <div
      onClick={() => onSelect(flipbook)}
      className={cn(
        'group cursor-pointer flex flex-col items-center relative transition-all duration-300 transform hover:-translate-y-4 hover:scale-[1.03] select-none',
        className
      )}
      style={{ perspective: '1200px' }}
    >

      <div
        className="relative w-36 sm:w-44 rounded-lg overflow-hidden border border-[#DCE3EC] transition-all duration-300 shadow-book group-hover:shadow-card-hover"
        style={{
          aspectRatio: '1 / 1.414',
          transform: 'rotateY(-12deg)',
          transformOrigin: 'left center'
        }}
      >

        {coverUrl ? (
          <img
            src={coverUrl}
            alt={flipbook.title}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full bg-[#E0E8FF] flex items-center justify-center p-4 text-center">
            <BookOpen className="w-8 h-8 text-[#0145F2]" />
          </div>
        )}

        <div className="absolute top-0 left-0 bottom-0 w-2.5 bg-[#0A1128]/15 pointer-events-none" />

        {isProtected && (
          <div className="absolute top-2 left-3 bg-[#E0E8FF] text-[#0145F2] border border-[#0145F2]/20 text-[9px] font-bold px-1.5 py-0.5 rounded-lg flex items-center gap-1">
            <Lock className="w-2.5 h-2.5" />
            <span>Passcode</span>
          </div>
        )}

        <div className="absolute inset-0 bg-[#0A1128]/15 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center backdrop-blur-xs">
          <span className="bg-[#FFFFFF] text-[#0A1128] font-bold text-xs px-3.5 py-2 rounded-lg shadow-card flex items-center gap-1.5 border border-[#DCE3EC]">
            <BookOpen className="w-3.5 h-3.5 text-[#0145F2]" />
            <span>Read Book</span>
          </span>
        </div>

        <div className="absolute bottom-2 right-2 bg-[#FFFFFF]/95 backdrop-blur-md text-[#0A1128] text-[10px] font-bold px-1.5 py-0.5 rounded-lg border border-[#DCE3EC]">
          {flipbook.pages.length}p
        </div>
      </div>

      <div className="text-center mt-3 max-w-[150px] space-y-0.5">
        <span className="text-xs font-bold line-clamp-1 text-[#0A1128] group-hover:text-[#0145F2] transition-colors">
          {flipbook.title}
        </span>
        <span className="text-[10px] block font-medium text-[#5A657D]">
          {flipbook.views.toLocaleString()} views
        </span>
      </div>
    </div>
  );
};
