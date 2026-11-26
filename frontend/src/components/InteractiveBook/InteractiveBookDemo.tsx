import React, { useEffect, useMemo, useState } from 'react';
import { InteractiveBook } from './InteractiveBook';
import type { Flipbook } from '../../types';
import { api } from '../../services/api';
import {
  Sliders, RotateCcw, BookOpen, Palette,
  Settings2, ArrowLeft, Lightbulb, Zap, HelpCircle, ArrowUpRight,
  Sparkles, Maximize2, Volume2, VolumeX
} from 'lucide-react';

interface InteractiveBookDemoProps {
  onBackToApp?: () => void;
  readerToken?: string | null;
  flipbooks?: Flipbook[];
  onOpenReader?: (token: string) => void;
}

const BOOK_FORM_FACTORS = [
  { id: 'magazine', label: 'Magazine', width: 310, height: 440 },
  { id: 'hardcover', label: 'Hardcover', width: 340, height: 460 },
  { id: 'pocket', label: 'Pocket', width: 270, height: 390 }
] as const;

export const InteractiveBookDemo: React.FC<InteractiveBookDemoProps> = ({
  onBackToApp,
  readerToken = null,
  flipbooks = [],
  onOpenReader
}) => {
  const [liveCatalog, setLiveCatalog] = useState<Flipbook[]>(flipbooks);
  const [selectedBookId, setSelectedBookId] = useState<string>('editorial');
  const [bookWidth, setBookWidth] = useState<number>(310);
  const [bookHeight, setBookHeight] = useState<number>(440);

  const [shadowBlur, setShadowBlur] = useState<number>(28);
  const [shadowSpread, setShadowSpread] = useState<number>(2);
  const [shadowOffsetY, setShadowOffsetY] = useState<number>(18);
  const [shadowColor, setShadowColor] = useState<string>('rgba(1, 69, 242, 0.14)');

  const [stiffness, setStiffness] = useState<number>(65);
  const [damping, setDamping] = useState<number>(14);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  const [currentSheet, setCurrentSheet] = useState<number>(0);
  const [totalSheets, setTotalSheets] = useState<number>(3);

  useEffect(() => {
    if (flipbooks.length > 0) {
      setLiveCatalog(flipbooks);
      return;
    }
    let mounted = true;
    api
      .getFlipbooks()
      .then((items) => {
        if (mounted && Array.isArray(items) && items.length > 0) {
          setLiveCatalog(items);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [flipbooks]);

  const livePlayableBooks = useMemo(
    () =>
      liveCatalog.filter(
        (fb) => Array.isArray(fb.pages) && fb.pages.some((p) => Boolean(p?.imageUrl))
      ),
    [liveCatalog]
  );

  const selectedLiveBook = useMemo(
    () => livePlayableBooks.find((fb) => fb.id === selectedBookId) || null,
    [livePlayableBooks, selectedBookId]
  );

  const activeShareToken = selectedLiveBook?.defaultShareToken || readerToken || null;

  const sciencePages = [
    <div key="sc0" className="w-full h-full p-6 bg-[#0145F2] text-[#FFFFFF] flex flex-col justify-between select-none">
      <div className="flex justify-between items-center text-xs font-mono">
        <span className="bg-[#FFFFFF]/20 px-2 py-0.5 rounded-lg font-bold">Grade 8 • STEM</span>
        <Zap className="w-4 h-4 text-[#FFFFFF]" />
      </div>
      <div>
        <h2 className="text-2xl font-black text-[#FFFFFF] leading-tight">CIRCUITS &amp; ELECTRICITY</h2>
        <p className="text-xs text-[#E0E8FF] mt-2">Hands-on Experiments: Ohm&apos;s Law &amp; Series Connections</p>
      </div>
      <div className="text-[11px] text-[#E0E8FF] border-t border-[#FFFFFF]/20 pt-2 flex justify-between">
        <span>Curriculum Series</span>
      </div>
    </div>,

    <div key="sc1" className="w-full h-full p-6 bg-[#EDF1F5] text-[#0A1128] flex flex-col justify-between select-none">
      <div>
        <span className="text-[10px] font-mono text-[#0145F2] font-bold uppercase">Safety Guide</span>
        <h3 className="text-lg font-bold text-[#0A1128] mt-1">Laboratory Guidelines</h3>
        <p className="text-xs text-[#5A657D] mt-2 leading-relaxed">
          Always ensure battery polarity is properly aligned. Inspect snap connectors and slide switches before completing circuit loops.
        </p>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono">National Science Framework</div>
    </div>,

    <div key="sc2" className="w-full h-full p-6 bg-[#FFFFFF] text-[#0A1128] flex flex-col justify-between select-none">
      <div>
        <div className="flex items-center gap-2 mb-2">
          <span className="bg-[#0145F2] text-[#FFFFFF] text-[10px] font-bold px-2 py-0.5 rounded-lg">Activity 1</span>
          <span className="text-xs font-bold text-[#0A1128]">Connect LED in Series</span>
        </div>
        <div className="p-3 bg-[#E0E8FF] rounded-lg border border-[#0145F2]/15 mb-3">
          <p className="text-[11px] text-[#0A1128] leading-snug">
            <strong>Problem Statement:</strong> Connect an LED, battery box, and slide switch so the switch controls the light.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[10px] font-semibold text-[#5A657D]">
          <div className="p-2 border border-[#DCE3EC] rounded-lg bg-[#EDF1F5] text-center">1. Battery Box</div>
          <div className="p-2 border border-[#DCE3EC] rounded-lg bg-[#EDF1F5] text-center">2. LED Module</div>
          <div className="p-2 border border-[#DCE3EC] rounded-lg bg-[#EDF1F5] text-center">3. Snap Grid</div>
          <div className="p-2 border border-[#DCE3EC] rounded-lg bg-[#EDF1F5] text-center">4. Slide Switch</div>
        </div>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono text-right">Page 1</div>
    </div>,

    <div key="sc3" className="w-full h-full p-6 bg-[#FFFFFF] text-[#0A1128] flex flex-col justify-between select-none">
      <div>
        <div className="flex items-center gap-2 mb-2">
          <span className="bg-[#E0E8FF] text-[#0145F2] text-[10px] font-bold px-2 py-0.5 rounded-lg">Topic 2</span>
          <span className="text-xs font-bold text-[#0A1128]">Introduction to Ohm&apos;s Law</span>
        </div>
        <div className="p-3 bg-[#EDF1F5] rounded-lg border border-[#DCE3EC] text-center mb-3">
          <span className="text-sm font-black text-[#0145F2]">V = I × R</span>
          <p className="text-[10px] text-[#5A657D] mt-0.5">Voltage = Current × Resistance</p>
        </div>
        <div className="text-xs text-[#5A657D] space-y-1.5 leading-relaxed">
          <p>• <strong className="text-[#0A1128]">Voltage (V):</strong> Electrical pressure</p>
          <p>• <strong className="text-[#0A1128]">Current (I):</strong> Flow rate of electrical charge</p>
          <p>• <strong className="text-[#0A1128]">Resistance (R):</strong> Opposition to current</p>
        </div>
      </div>
      <div className="text-[10px] text-[#5A657D] font-mono text-right">Page 2</div>
    </div>,

    <div key="sc4" className="w-full h-full p-6 bg-[#0035C0] text-[#FFFFFF] flex flex-col justify-between select-none">
      <div className="text-right text-[10px] font-mono text-[#E0E8FF]">END OF MODULE</div>
      <div className="text-center my-auto">
        <Lightbulb className="w-10 h-10 text-[#E0E8FF] mx-auto mb-2" />
        <h3 className="text-lg font-bold">Concept Mastered!</h3>
        <p className="text-xs text-[#E0E8FF] mt-1">Click to close and return to Cover.</p>
      </div>
      <div className="text-[10px] text-center text-[#E0E8FF] border-t border-[#FFFFFF]/20 pt-2 font-mono">
        Grade 8 Interactive Textbook
      </div>
    </div>
  ];

  const liveBookPages = useMemo(() => {
    if (!selectedLiveBook) return null;
    const validPages = (selectedLiveBook.pages || []).filter((p) => Boolean(p?.imageUrl)).slice(0, 8);
    if (validPages.length === 0) return null;
    return validPages.map((pg, idx) => (
      <div
        key={pg.pageNumber ?? idx}
        className="w-full h-full bg-[#FFFFFF] flex flex-col justify-between select-none overflow-hidden"
      >
        <img
          src={pg.imageUrl}
          alt={`${selectedLiveBook.title} page ${pg.pageNumber ?? idx + 1}`}
          className="w-full h-full object-cover"
          draggable={false}
        />
      </div>
    ));
  }, [selectedLiveBook]);

  const resolvedPages =
    selectedBookId === 'science'
      ? sciencePages
      : selectedLiveBook && liveBookPages
        ? liveBookPages
        : undefined;

  return (
    <div className="min-h-screen bg-[#EDF1F5] text-[#0F172A] flex flex-col overflow-x-hidden">
      <header className="border-b border-slate-200/80 bg-[#FFFFFF] px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-[0_2px_12px_rgb(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          {onBackToApp && (
            <button
              type="button"
              onClick={onBackToApp}
              className="min-h-10 inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 transition text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#0145F2]" />
              <span>Back to Studio</span>
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-[#0145F2] text-[#FFFFFF] shadow-[0_6px_16px_rgba(1,69,242,0.28)] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-extrabold text-[#0F172A] flex flex-wrap items-center gap-2">
                <span>Flipverse 3D Book Studio</span>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2]">
                  Live Physics Workbench
                </span>
              </h1>
              <p className="text-[11px] text-[#475569] truncate">
                Tactile CSS 3D Transforms · Spring Momentum · Real-Time Drop Shadows
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeShareToken && (
            <a
              href={`/s/${encodeURIComponent(activeShareToken)}`}
              onClick={(e) => {
                if (onOpenReader) {
                  e.preventDefault();
                  onOpenReader(activeShareToken);
                }
              }}
              className="min-h-10 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] text-[#FFFFFF] text-xs font-bold shadow-[0_6px_16px_rgba(1,69,242,0.24)] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
            >
              <span>Open Live Reader</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          )}

          <div className="flex flex-wrap items-center gap-1 bg-[#EDF1F5] p-1 rounded-lg border border-slate-200/80 text-xs">
            <button
              type="button"
              onClick={() => setSelectedBookId('editorial')}
              className={`min-h-8 px-3 py-1 rounded-lg font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] ${
                selectedBookId === 'editorial'
                  ? 'bg-[#0145F2] text-[#FFFFFF] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Editorial Magazine
            </button>
            <button
              type="button"
              onClick={() => setSelectedBookId('science')}
              className={`min-h-8 px-3 py-1 rounded-lg font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] ${
                selectedBookId === 'science'
                  ? 'bg-[#0145F2] text-[#FFFFFF] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              STEM Textbook
            </button>
            {livePlayableBooks.slice(0, 3).map((fb) => (
              <button
                key={fb.id}
                type="button"
                onClick={() => setSelectedBookId(fb.id)}
                className={`min-h-8 max-w-[160px] truncate px-3 py-1 rounded-lg font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] ${
                  selectedBookId === fb.id
                    ? 'bg-[#0145F2] text-[#FFFFFF] shadow-sm'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
                title={fb.title}
              >
                {fb.title}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 flex flex-col items-center justify-between p-5 sm:p-8 lg:p-10 relative overflow-hidden bg-[#EDF1F5] gap-6">
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none opacity-55 [background-image:radial-gradient(#CBD5E1_1px,transparent_1px)] [background-size:24px_24px]"
          />

          <div className="relative z-10 w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 bg-[#FFFFFF]/95 backdrop-blur-sm border border-slate-200/80 rounded-lg px-4 py-2.5 shadow-[0_6px_20px_rgb(15,23,42,0.04)] text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
              <span className="font-bold text-[#0F172A] truncate">
                {selectedLiveBook
                  ? selectedLiveBook.title
                  : selectedBookId === 'science'
                    ? 'STEM Textbook (Ohm’s Law)'
                    : 'Editorial Magazine Edition'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold tabular-nums">
              <span className="px-2 py-0.5 rounded-lg bg-[#EDF1F5] text-[#475569]">
                {bookWidth} × {bookHeight}px
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2]">
                Sheet {Math.min(currentSheet + 1, totalSheets)} / {totalSheets}
              </span>
            </div>
          </div>

          <div className="relative z-10 flex-1 flex items-center justify-center w-full py-2">
            <InteractiveBook
              key={`${selectedBookId}-${liveBookPages?.length || 0}`}
              pages={resolvedPages}
              width={bookWidth}
              height={bookHeight}
              shadowBlur={shadowBlur}
              shadowSpread={shadowSpread}
              shadowOffsetY={shadowOffsetY}
              shadowColor={shadowColor}
              stiffness={stiffness}
              damping={damping}
              soundEnabled={soundEnabled}
              onPageChange={(sheet, total) => {
                setCurrentSheet(sheet);
                setTotalSheets(total);
              }}
              showControls={true}
            />
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 text-xs text-[#475569] bg-[#FFFFFF] border border-slate-200/80 px-4 py-2.5 rounded-lg shadow-[0_6px_20px_rgb(15,23,42,0.04)]">
            <HelpCircle className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
            <span>
              Click page corners or use <strong className="text-[#0F172A]">Arrow Left / Right</strong> to turn pages.
            </span>
          </div>
        </div>

        <aside className="w-full lg:w-[340px] border-t lg:border-t-0 lg:border-l border-slate-200/80 bg-[#FFFFFF] p-5 sm:p-6 overflow-y-auto space-y-5 text-sm">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200/80">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#0145F2]" />
              <h2 className="font-bold text-[#0F172A] text-xs uppercase tracking-wider">
                Physics &amp; Geometry
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-label={soundEnabled ? 'Mute page sound' : 'Unmute page sound'}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-[11px] font-bold text-[#0F172A] transition"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-[#0145F2]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-[#64748B]" />
              )}
              <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>
          </div>

          <div className="rounded-lg bg-[#EDF1F5] border border-slate-200/80 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
              <Maximize2 className="w-3.5 h-3.5 text-[#0145F2]" />
              <span>Form Factor Presets</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {BOOK_FORM_FACTORS.map((preset) => {
                const isSelected = bookWidth === preset.width && bookHeight === preset.height;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setBookWidth(preset.width);
                      setBookHeight(preset.height);
                    }}
                    className={`min-h-9 px-2 py-1.5 rounded-lg text-[11px] font-bold transition border ${
                      isSelected
                        ? 'bg-[#0145F2] border-[#0145F2] text-[#FFFFFF]'
                        : 'bg-[#FFFFFF] border-slate-200/80 text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg bg-[#EDF1F5]/70 border border-slate-200/80 p-4 space-y-3">
            <label htmlFor="book-width-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between">
              <span>Page Width</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{bookWidth}px</span>
            </label>
            <input
              id="book-width-range"
              type="range"
              min={260}
              max={380}
              value={bookWidth}
              onChange={(e) => setBookWidth(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />

            <label htmlFor="book-height-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between pt-1">
              <span>Page Height</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{bookHeight}px</span>
            </label>
            <input
              id="book-height-range"
              type="range"
              min={380}
              max={540}
              value={bookHeight}
              onChange={(e) => setBookHeight(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />
          </div>

          <div className="rounded-lg bg-[#EDF1F5]/70 border border-slate-200/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Palette className="w-3.5 h-3.5 text-[#0145F2]" />
              <span className="text-xs font-bold text-[#0F172A]">Dynamic Drop Shadow</span>
            </div>

            <label htmlFor="shadow-blur-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between">
              <span>Shadow Blur</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{shadowBlur}px</span>
            </label>
            <input
              id="shadow-blur-range"
              type="range"
              min={10}
              max={65}
              value={shadowBlur}
              onChange={(e) => setShadowBlur(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />

            <label htmlFor="shadow-offset-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between pt-1">
              <span>Shadow Vertical Offset</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{shadowOffsetY}px</span>
            </label>
            <input
              id="shadow-offset-range"
              type="range"
              min={10}
              max={50}
              value={shadowOffsetY}
              onChange={(e) => setShadowOffsetY(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />

            <label htmlFor="shadow-spread-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between pt-1">
              <span>Shadow Spread</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{shadowSpread}px</span>
            </label>
            <input
              id="shadow-spread-range"
              type="range"
              min={0}
              max={15}
              value={shadowSpread}
              onChange={(e) => setShadowSpread(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />

            <div className="pt-1.5">
              <span className="text-[11px] text-[#475569] font-semibold mb-2 block">Shadow Tint</span>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { name: 'Electric Blue', val: 'rgba(1, 69, 242, 0.14)', bg: 'bg-[#0145F2]' },
                  { name: 'Cobalt Deep', val: 'rgba(0, 55, 200, 0.20)', bg: 'bg-[#0037C8]' },
                  { name: 'Slate Ink', val: 'rgba(15, 23, 42, 0.16)', bg: 'bg-[#0F172A]' },
                  { name: 'Muted Slate', val: 'rgba(100, 116, 139, 0.22)', bg: 'bg-[#64748B]' }
                ].map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    aria-label={c.name}
                    onClick={() => setShadowColor(c.val)}
                    className={`h-8 rounded-lg border transition ${c.bg} ${
                      shadowColor === c.val
                        ? 'border-[#0F172A] scale-105 ring-2 ring-[#EEF3FF]'
                        : 'border-slate-200/80'
                    }`}
                    title={c.name}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-[#EDF1F5]/70 border border-slate-200/80 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Settings2 className="w-3.5 h-3.5 text-[#0145F2]" />
              <span className="text-xs font-bold text-[#0F172A]">Framer Motion Spring</span>
            </div>

            <label htmlFor="spring-stiffness-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between">
              <span>Stiffness (Momentum)</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{stiffness}</span>
            </label>
            <input
              id="spring-stiffness-range"
              type="range"
              min={40}
              max={120}
              value={stiffness}
              onChange={(e) => setStiffness(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />

            <label htmlFor="spring-damping-range" className="text-xs font-semibold text-[#475569] flex items-center justify-between pt-1">
              <span>Damping (Friction)</span>
              <span className="font-mono text-[#0145F2] font-bold tabular-nums">{damping}</span>
            </label>
            <input
              id="spring-damping-range"
              type="range"
              min={8}
              max={25}
              value={damping}
              onChange={(e) => setDamping(Number(e.target.value))}
              className="w-full accent-[#0145F2]"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setBookWidth(310);
              setBookHeight(440);
              setShadowBlur(28);
              setShadowSpread(2);
              setShadowOffsetY(18);
              setShadowColor('rgba(1, 69, 242, 0.14)');
              setStiffness(65);
              setDamping(14);
              setSoundEnabled(true);
            }}
            className="w-full min-h-11 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#0145F2]" />
            <span>Reset Sliders to Defaults</span>
          </button>
        </aside>
      </div>
    </div>
  );
};
