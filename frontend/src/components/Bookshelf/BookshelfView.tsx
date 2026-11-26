import React, { useState } from 'react';
import { BookOpen, Search } from 'lucide-react';
import { Flipbook } from '../../types';

interface BookshelfViewProps {
  flipbooks: Flipbook[];
  onSelectFlipbook: (flipbook: Flipbook) => void;
  title?: string;
  subtitle?: string;
}

export const BookshelfView: React.FC<BookshelfViewProps> = ({
  flipbooks,
  onSelectFlipbook,
  title = 'Digital Bookshelf',
  subtitle = 'Interactive Publication Library Showcase'
}) => {
  const [theme, setTheme] = useState<'wood' | 'glass'>('wood');
  const [search, setSearch] = useState<string>('');

  const filtered = flipbooks.filter(b =>
    b.title.toLowerCase().includes(search.toLowerCase()) ||
    (b.description && b.description.toLowerCase().includes(search.toLowerCase()))
  );

  const booksPerShelf = 4;
  const shelves: Flipbook[][] = [];
  for (let i = 0; i < filtered.length; i += booksPerShelf) {
    shelves.push(filtered.slice(i, i + booksPerShelf));
  }

  return (
    <div className="w-full space-y-8 select-none font-sans">

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0A1128] flex items-center gap-2">
            <span>{title}</span>
            <span className="text-xs font-medium bg-[#E0E8FF] text-[#0145F2] px-2.5 py-0.5 rounded-lg">
              Flipverse 3D Shelf
            </span>
          </h2>
          <p className="text-xs text-[#5A657D] mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#5A657D] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter bookshelf..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-[#FFFFFF] text-[#0A1128] placeholder:text-[#5A657D] border border-[#DCE3EC] rounded-lg focus:outline-none focus:border-[#0145F2] focus:ring-4 focus:ring-[#E0E8FF]"
            />
          </div>

          <div className="flex bg-[#EDF1F5] border border-[#DCE3EC] p-1 rounded-lg text-xs font-semibold">
            <button
              onClick={() => setTheme('wood')}
              className={`px-3 py-1 rounded-lg transition ${
                theme === 'wood' ? 'bg-[#0145F2] text-[#FFFFFF] shadow-card' : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              Classic Shelf
            </button>
            <button
              onClick={() => setTheme('glass')}
              className={`px-3 py-1 rounded-lg transition ${
                theme === 'glass' ? 'bg-[#0145F2] text-[#FFFFFF] shadow-card' : 'text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              Modern Glass
            </button>
          </div>
        </div>
      </div>

      <div className={`rounded-lg p-6 sm:p-10 border transition-all shadow-card ${
        theme === 'wood'
          ? 'bg-[#FFFFFF] border-[#DCE3EC]'
          : 'bg-[#FFFFFF]/90 backdrop-blur-md border-[#DCE3EC]'
      }`}>
        {shelves.length === 0 ? (
          <div className="text-center py-12 text-[#5A657D] text-xs">
            No publications found matching your search.
          </div>
        ) : (
          <div className="space-y-16">
            {shelves.map((shelf, shelfIdx) => (
              <div key={shelfIdx} className="relative">

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-8 px-4 sm:px-8 items-end relative z-10">
                  {shelf.map(book => (
                    <div
                      key={book.id}
                      onClick={() => onSelectFlipbook(book)}
                      className="group cursor-pointer flex flex-col items-center relative transition-all duration-300 transform hover:-translate-y-4 hover:scale-[1.03]"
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
                        <img
                          src={book.thumbnailUrl || book.pages[0]?.imageUrl}
                          alt={book.title}
                          className="w-full h-full object-cover"
                        />

                        <div className="absolute top-0 left-0 bottom-0 w-2.5 bg-[#0A1128]/15 pointer-events-none" />

                        <div className="absolute inset-0 bg-[#0A1128]/15 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center backdrop-blur-xs">
                          <span className="bg-[#FFFFFF] text-[#0A1128] font-bold text-xs px-3 py-1.5 rounded-lg shadow-card border border-[#DCE3EC] flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-[#0145F2]" />
                            <span>Read</span>
                          </span>
                        </div>

                        <div className="absolute bottom-2 right-2 bg-[#FFFFFF]/95 backdrop-blur-md text-[#0A1128] text-[9px] font-bold px-1.5 py-0.5 rounded-lg border border-[#DCE3EC]">
                          {book.pages.length}p
                        </div>
                      </div>

                      <div className="text-center mt-3 max-w-[150px]">
                        <span className="text-xs font-bold text-[#0A1128] group-hover:text-[#0145F2] line-clamp-1 transition">
                          {book.title}
                        </span>
                        <span className="text-[10px] text-[#5A657D] block">
                          {book.views.toLocaleString()} views
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="relative mt-2">
                  {theme === 'wood' ? (
                    <div className="w-full">
                      <div className="h-3.5 bg-[#EDF1F5] rounded-lg border-t border-[#DCE3EC]" />
                      <div className="h-3.5 bg-[#DCE3EC] rounded-lg shadow-card border-t border-[#DCE3EC]" />
                    </div>
                  ) : (
                    <div className="w-full">
                      <div className="h-3 bg-[#E0E8FF] rounded-lg border-t border-[#FFFFFF]" />
                      <div className="h-3 bg-[#EDF1F5] rounded-lg border-t border-[#DCE3EC] shadow-card" />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
