import React, { useMemo, useState } from 'react';
import { BookOpen, Lock, RefreshCw, Search, ShieldCheck, ArrowUpRight, Sparkles } from 'lucide-react';
import { Flipbook } from '../../../types';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { StaggerReveal } from '../../../components/motion/StaggerReveal';
import { PagePeelCorner } from '../../../components/InteractiveBook/PagePeelCorner';
import { cn } from '../../../utils/cn';

export interface BookshelfSectionProps {
  flipbooks: Flipbook[];
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSelectFlipbook: (flipbook: Flipbook) => void;
  onOpenShareToken?: (token: string) => void;
  onCreateClick?: () => void;
}

type AccessFilter = 'all' | 'open' | 'protected';

export const LiveShowcase: React.FC<BookshelfSectionProps> = ({
  flipbooks,
  isLoading = false,
  error = null,
  onRetry,
  onSelectFlipbook,
  onOpenShareToken,
  onCreateClick
}) => {
  const [search, setSearch] = useState('');
  const [accessFilter, setAccessFilter] = useState<AccessFilter>('all');
  const [hoveredBookId, setHoveredBookId] = useState<string | null>(null);

  const openBook = (book: Flipbook) => {
    if (book.defaultShareToken && onOpenShareToken) {
      onOpenShareToken(book.defaultShareToken);
      return;
    }
    onSelectFlipbook(book);
  };

  const publicBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flipbooks.filter((book) => {
      const isPublic = !book.visibility || book.visibility === 'public';
      if (!isPublic) return false;

      const isProtected = Boolean(book.hasPassword || book.status === 'password');
      if (accessFilter === 'open' && isProtected) return false;
      if (accessFilter === 'protected' && !isProtected) return false;

      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        Boolean(book.description && book.description.toLowerCase().includes(q))
      );
    });
  }, [flipbooks, search, accessFilter]);

  const handleReadNow = (e: React.MouseEvent, book: Flipbook) => {
    if (book.defaultShareToken && onOpenShareToken) {
      e.preventDefault();
      onOpenShareToken(book.defaultShareToken);
      return;
    }
    if (!book.defaultShareToken) {
      e.preventDefault();
      onSelectFlipbook(book);
    }
  };

  return (
    <SectionContainer
      id="showcase"
      className="bg-[#FFFFFF] border-t border-[#DCE3EC]"
      badge={
        <Badge variant="primary" size="sm" icon={<Sparkles className="w-3.5 h-3.5 text-[#0145F2]" />}>
          Live Public Showcase
        </Badge>
      }
      title="Explore Live 3D Flipbooks"
      description="Real public publications fetched live from Flipverse. Open any book immediately in the zero-login 3D reader."
    >
      <div id="bookshelf" className="space-y-6">

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#EDF1F5] p-4 rounded-lg border border-[#DCE3EC]">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#5A657D] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search public flipbooks"
              placeholder="Search public flipbooks by title or topic..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm bg-[#FFFFFF] text-[#0A1128] placeholder:text-[#5A657D] border border-[#DCE3EC] rounded-lg focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#0145F2]/25 transition"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-[#FFFFFF] p-1 rounded-lg border border-[#DCE3EC] self-start sm:self-auto">
            {([
              { id: 'all', label: 'All Books' },
              { id: 'open', label: 'Open Access' },
              { id: 'protected', label: 'Passcode' }
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAccessFilter(opt.id)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                  accessFilter === opt.id
                    ? 'bg-[#0145F2] text-[#FFFFFF]'
                    : 'text-[#5A657D] hover:text-[#0A1128] hover:bg-[#E0E8FF]/60'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div role="status" aria-busy="true" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <span className="sr-only">Loading public showcase...</span>
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] p-4 space-y-4 shadow-card"
              >
                <div className="aspect-[3/4] rounded-lg fv-shimmer" />
                <div className="h-4 w-3/4 rounded fv-shimmer" />
                <div className="h-9 w-full rounded-lg fv-shimmer" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] p-10 text-center space-y-3">
            <p className="text-sm font-extrabold text-[#0A1128]">Unable to load live showcase</p>
            <p className="text-xs text-[#5A657D]">{error}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : publicBooks.length === 0 ? (
          <div className="rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] p-12 text-center space-y-4">
            <div className="w-12 h-12 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center mx-auto">
              <BookOpen className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-extrabold text-[#0A1128]">
                {search.trim() || accessFilter !== 'all'
                  ? 'No matching public flipbooks found'
                  : 'No public flipbooks published yet'}
              </p>
              <p className="text-xs sm:text-sm text-[#5A657D] max-w-md mx-auto">
                {search.trim() || accessFilter !== 'all'
                  ? 'Try clearing your search or switching the access filter.'
                  : 'Upload a PDF above and set visibility to Public to showcase it in the community library.'}
              </p>
            </div>
            {onCreateClick && !search.trim() && accessFilter === 'all' && (
              <button
                type="button"
                onClick={onCreateClick}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                Publish the First Flipbook
              </button>
            )}
          </div>
        ) : (
          <StaggerReveal className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6" itemClassName="h-full">
            {publicBooks.map((book) => {
              const coverUrl = book.thumbnailUrl || book.pages[0]?.imageUrl;
              const isProtected = Boolean(book.hasPassword || book.status === 'password');
              const readHref = book.defaultShareToken
                ? `/s/${encodeURIComponent(book.defaultShareToken)}`
                : `/view/${encodeURIComponent(book.id)}`;

              return (
                <article
                  key={book.id}
                  onMouseEnter={() => setHoveredBookId(book.id)}
                  onMouseLeave={() => setHoveredBookId(null)}
                  className="group bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card hover:border-[#0145F2]/50 hover:-translate-y-1 transition-all duration-300 overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div
                      onClick={() => openBook(book)}
                      className="relative m-3 mb-0 rounded-lg aspect-[3/4] bg-[#EDF1F5] border border-[#DCE3EC] overflow-hidden cursor-pointer"
                    >
                      {coverUrl ? (
                        <img
                          src={coverUrl}
                          alt={book.title}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#E0E8FF]/60">
                          <BookOpen className="w-10 h-10 text-[#0145F2] mb-2" />
                          <span className="text-xs font-bold text-[#0A1128] line-clamp-2">
                            {book.title}
                          </span>
                        </div>
                      )}

                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        {isProtected ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF]/95 border border-[#DCE3EC] text-[10px] font-bold text-[#0145F2]">
                            <Lock className="w-3 h-3" />
                            Passcode
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E0E8FF] text-[10px] font-bold text-[#0145F2]">
                            <ShieldCheck className="w-3 h-3" />
                            Public
                          </span>
                        )}
                      </div>

                      <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-[#FFFFFF]/95 border border-[#DCE3EC] text-[11px] font-bold text-[#0A1128]">
                        {book.pages.length} {book.pages.length === 1 ? 'page' : 'pages'}
                      </div>

                      <PagePeelCorner
                        side="right"
                        isCover={false}
                        ariaLabel={`Open ${book.title}`}
                        onActivate={() => openBook(book)}
                        cardHovered={hoveredBookId === book.id}
                        cornerRadiusPx={8}
                      />
                    </div>

                    <div className="p-4 space-y-1.5">
                      <h3 className="text-sm font-extrabold text-[#0A1128] line-clamp-1 group-hover:text-[#0145F2] transition-colors">
                        {book.title}
                      </h3>
                      <p className="text-xs text-[#5A657D]">
                        {book.views.toLocaleString()} {book.views === 1 ? 'view' : 'views'}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 pb-4">
                    <a
                      href={readHref}
                      onClick={(e) => handleReadNow(e, book)}
                      className="w-full min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                    >
                      <span>Read Now</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </article>
              );
            })}
          </StaggerReveal>
        )}
      </div>
    </SectionContainer>
  );
};

export const BookshelfSection = LiveShowcase;
