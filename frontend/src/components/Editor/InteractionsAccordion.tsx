import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Link, Image as ImageIcon, Type, Video, Volume2, Globe, Trash2, ChevronRight, MousePointer } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore } from '../../stores/useEditorStore';
import { api } from '../../services/api';
import type { InteractionType, FlipbookInteraction } from '../../types';
import { getErrorMessage } from '../../utils/errors';

interface ToolDef {
  type: InteractionType;
  label: string;
  icon: React.ReactNode;
  color: string;
}

const TOOLS: ToolDef[] = [
  { type: 'link', label: 'Link', icon: <Link size={14} />, color: 'text-[#0145F2]' },
  { type: 'image', label: 'Image', icon: <ImageIcon size={14} />, color: 'text-[#047857]' },
  { type: 'text', label: 'Text', icon: <Type size={14} />, color: 'text-slate-600' },
  { type: 'video', label: 'Video', icon: <Video size={14} />, color: 'text-rose-600' },
  { type: 'audio', label: 'Audio', icon: <Volume2 size={14} />, color: 'text-[#B45309]' },
  { type: 'web', label: 'Web', icon: <Globe size={14} />, color: 'text-sky-600' }
];

const TOOL_BY_TYPE: Record<InteractionType, ToolDef> = {
  link: TOOLS[0],
  image: TOOLS[1],
  text: TOOLS[2],
  video: TOOLS[3],
  audio: TOOLS[4],
  web: TOOLS[5]
};

function toolLabel(type: InteractionType): string {
  return TOOL_BY_TYPE[type]?.label ?? type;
}

function toolIcon(type: InteractionType): React.ReactNode {
  return TOOL_BY_TYPE[type]?.icon ?? <MousePointer size={14} />;
}

export interface InteractionsAccordionProps {
  onNotify?: (msg: string, kind?: 'success' | 'error') => void;
}

export const InteractionsAccordion: React.FC<InteractionsAccordionProps> = ({ onNotify }) => {
  const {
    ebookId,
    activeTool,
    setActiveTool,
    selectedInteractionId,
    setSelectedInteractionId,
    interactions,
    pageManifest,
    currentPageIndex,
    removeInteractionLocal
  } = useEditorStore(
    useShallow((s) => ({
      ebookId: s.ebookId,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      selectedInteractionId: s.selectedInteractionId,
      setSelectedInteractionId: s.setSelectedInteractionId,
      interactions: s.interactions,
      pageManifest: s.pageManifest,
      currentPageIndex: s.currentPageIndex,
      removeInteractionLocal: s.removeInteractionLocal
    }))
  );

  const currentPage = pageManifest[currentPageIndex];
  const currentPageInteractions = useMemo(
    () => (currentPage ? interactions.filter((i) => i.pageId === currentPage.pageId) : []),
    [interactions, currentPage]
  );

  const handleToolClick = (type: InteractionType) => {
    setActiveTool(activeTool === type ? null : type);
    setSelectedInteractionId(null);
  };

  const handleDelete = async (interaction: FlipbookInteraction, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!ebookId) return;
    try {
      await api.deleteInteraction(ebookId, interaction.id);
      removeInteractionLocal(interaction.id);
      if (selectedInteractionId === interaction.id) setSelectedInteractionId(null);
      onNotify?.('Hotspot removed.');
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to remove hotspot'), 'error');
    }
  };

  const handleSelect = (id: string) => {
    setActiveTool(null);
    setSelectedInteractionId(selectedInteractionId === id ? null : id);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-slate-200/80">
        <p className="text-[11px] font-bold text-[#5A657D] uppercase tracking-wider mb-2.5">Add Hotspot</p>
        <div className="grid grid-cols-3 gap-2">
          {TOOLS.map((tool) => {
            const active = activeTool === tool.type;
            return (
              <motion.button
                key={tool.type}
                type="button"
                whileTap={{ scale: 0.95 }}
                onClick={() => handleToolClick(tool.type)}
                aria-pressed={active}
                className={
                  `flex flex-col items-center gap-1.5 p-2.5 rounded-lg border text-xs font-bold transition-all duration-150 ` +
                  (active
                    ? 'border-[#0145F2] bg-[#EEF3FF] text-[#0145F2] shadow-sm ring-2 ring-[#0145F2]/15'
                    : 'border-slate-200/80 bg-[#FFFFFF] text-[#475569] hover:border-[#0145F2]/40 hover:bg-[#EDF1F5]/50 hover:text-[#0F172A]')
                }
              >
                <span className={active ? 'text-[#0145F2]' : tool.color}>{tool.icon}</span>
                <span>{tool.label}</span>
              </motion.button>
            );
          })}
        </div>
        <AnimatePresence>
          {activeTool && (
            <motion.p
              initial={{ opacity: 0, height: 0, marginTop: 0 }}
              animate={{ opacity: 1, height: 'auto', marginTop: 10 }}
              exit={{ opacity: 0, height: 0, marginTop: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="text-xs text-[#0145F2] font-semibold bg-[#EEF3FF] border border-[#D6E2FF] px-2.5 py-1.5 rounded-lg overflow-hidden"
            >
              Click the page canvas to drop a {toolLabel(activeTool)} hotspot
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        <p className="text-[11px] font-bold text-[#5A657D] uppercase tracking-wider mb-2.5 flex items-center justify-between">
          <span>Page {currentPageIndex + 1} Hotspots</span>
          {currentPageInteractions.length > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-[#EEF3FF] text-[#0145F2] text-[10px] tabular-nums">
              {currentPageInteractions.length}
            </span>
          )}
        </p>

        {currentPageInteractions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 px-4 rounded-lg bg-[#EDF1F5]/70 border border-slate-200/75 text-center">
            <MousePointer size={26} className="text-[#94A3B8] mb-2" />
            <p className="text-xs font-semibold text-[#475569]">No hotspots on this page</p>
            <p className="text-[11px] text-[#5A657D] mt-0.5">Choose a tool above, then click the page</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            <AnimatePresence initial={false}>
              {currentPageInteractions.map((interaction) => {
                const selected = selectedInteractionId === interaction.id;
                return (
                  <motion.li
                    key={interaction.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelect(interaction.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelect(interaction.id);
                        }
                      }}
                      className={
                        `w-full flex items-center gap-2 px-3 py-2 rounded-lg border text-left cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] ` +
                        (selected
                          ? 'border-[#0145F2] bg-[#EEF3FF] text-[#0145F2] shadow-sm'
                          : 'border-slate-200/80 bg-white text-[#0F172A] hover:border-slate-300 hover:bg-[#EDF1F5]/50')
                      }
                    >
                      <span className={selected ? 'shrink-0 text-[#0145F2]' : 'shrink-0 text-[#5A657D]'}>
                        {toolIcon(interaction.type)}
                      </span>
                      <span className="flex-1 text-xs font-bold truncate">
                        {toolLabel(interaction.type)}
                        <span className="ml-1.5 text-[#5A657D] font-normal">
                          {String(
                            interaction.payload?.label ??
                              interaction.payload?.title ??
                              interaction.payload?.text ??
                              interaction.payload?.url ??
                              interaction.payload?.imageUrl ??
                              interaction.payload?.videoUrl ??
                              interaction.payload?.audioUrl ??
                              ''
                          ).slice(0, 24) || '—'}
                        </span>
                      </span>
                      <ChevronRight
                        size={13}
                        className={`transition-opacity shrink-0 ${selected ? 'opacity-100 text-[#0145F2]' : 'opacity-0'}`}
                      />
                      <button
                        type="button"
                        aria-label="Delete hotspot"
                        onClick={(e) => void handleDelete(interaction, e)}
                        className="shrink-0 p-1 rounded-lg text-[#5A657D] hover:text-[#BE123C] hover:bg-[#FFF1F2] transition-colors active:scale-95"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </div>
  );
};
