import React, { useMemo } from 'react';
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
  { type: 'link', label: 'Link', icon: <Link size={14} />, color: 'text-blue-500' },
  { type: 'image', label: 'Image', icon: <ImageIcon size={14} />, color: 'text-green-500' },
  { type: 'text', label: 'Text', icon: <Type size={14} />, color: 'text-purple-500' },
  { type: 'video', label: 'Video', icon: <Video size={14} />, color: 'text-red-500' },
  { type: 'audio', label: 'Audio', icon: <Volume2 size={14} />, color: 'text-yellow-500' },
  { type: 'web', label: 'Web', icon: <Globe size={14} />, color: 'text-indigo-500' },
];

function toolLabel(type: InteractionType): string {
  return TOOLS.find(t => t.type === type)?.label ?? type;
}

function toolIcon(type: InteractionType): React.ReactNode {
  return TOOLS.find(t => t.type === type)?.icon ?? <MousePointer size={14} />;
}

export const InteractionsAccordion: React.FC = () => {
  const {
    ebookId,
    activeTool,
    setActiveTool,
    selectedInteractionId,
    setSelectedInteractionId,
    interactions,
    pageManifest,
    currentPageIndex,
    removeInteractionLocal,
  } = useEditorStore(
    useShallow(s => ({
      ebookId: s.ebookId,
      activeTool: s.activeTool,
      setActiveTool: s.setActiveTool,
      selectedInteractionId: s.selectedInteractionId,
      setSelectedInteractionId: s.setSelectedInteractionId,
      interactions: s.interactions,
      pageManifest: s.pageManifest,
      currentPageIndex: s.currentPageIndex,
      removeInteractionLocal: s.removeInteractionLocal,
    }))
  );

  const currentPage = pageManifest[currentPageIndex];
  const currentPageInteractions = useMemo(
    () => currentPage ? interactions.filter(i => i.pageId === currentPage.pageId) : [],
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
    } catch (err: unknown) {
      console.error(getErrorMessage(err, "Operation failed"));
    }
  };

  const handleSelect = (id: string) => {
    setActiveTool(null);
    setSelectedInteractionId(selectedInteractionId === id ? null : id);
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-[#DCE3EC]">
        <p className="text-xs font-semibold text-[#5A657D] uppercase tracking-wider mb-2">Add Hotspot</p>
        <div className="grid grid-cols-3 gap-1.5">
          {TOOLS.map(tool => (
            <button
              key={tool.type}
              type="button"
              onClick={() => handleToolClick(tool.type)}
              aria-pressed={activeTool === tool.type}
              className={
                `flex flex-col items-center gap-1 p-2 rounded-lg border text-xs font-medium transition-colors ` +
                (activeTool === tool.type
                  ? 'border-[#0145F2] bg-[#0145F2]/10 text-[#0145F2]'
                  : 'border-[#DCE3EC] bg-white text-[#5A657D] hover:border-[#0145F2]/40 hover:text-[#0A1128]')
              }
            >
              <span className={activeTool === tool.type ? 'text-[#0145F2]' : tool.color}>
                {tool.icon}
              </span>
              {tool.label}
            </button>
          ))}
        </div>
        {activeTool && (
          <p className="mt-2 text-xs text-[#0145F2] font-medium">
            Click on the page canvas to place a {toolLabel(activeTool)} hotspot
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        <p className="text-xs font-semibold text-[#5A657D] uppercase tracking-wider mb-2">
          Page {currentPageIndex + 1} Hotspots
          {currentPageInteractions.length > 0 && (
            <span className="ml-1 normal-case font-normal">({currentPageInteractions.length})</span>
          )}
        </p>

        {currentPageInteractions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <MousePointer size={28} className="text-[#DCE3EC] mb-2" />
            <p className="text-xs text-[#5A657D]">No hotspots on this page</p>
            <p className="text-xs text-[#5A657D]/70 mt-0.5">Select a tool above, then click the canvas</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {currentPageInteractions.map(interaction => (
              <li key={interaction.id}>
                <button
                  type="button"
                  onClick={() => handleSelect(interaction.id)}
                  className={
                    `w-full flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors ` +
                    (selectedInteractionId === interaction.id
                      ? 'border-[#0145F2] bg-[#0145F2]/5 text-[#0145F2]'
                      : 'border-[#DCE3EC] bg-white text-[#0A1128] hover:border-[#0145F2]/30')
                  }
                >
                  <span className="shrink-0 text-[#5A657D]">{toolIcon(interaction.type)}</span>
                  <span className="flex-1 text-xs font-medium truncate">
                    {toolLabel(interaction.type)}
                    <span className="ml-1 text-[#5A657D] font-normal">
                      {String(interaction.payload?.label ?? interaction.payload?.url ?? '').slice(0, 24) || '—'}
                    </span>
                  </span>
                  <ChevronRight size={12} className={selectedInteractionId === interaction.id ? 'opacity-100' : 'opacity-0'} />
                  <button
                    type="button"
                    aria-label="Delete hotspot"
                    onClick={e => void handleDelete(interaction, e)}
                    className="shrink-0 p-1 rounded text-[#5A657D] hover:text-red-500 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 size={12} />
                  </button>
                </button>
              </li>
            ))}
          </ul>
        )}

        {interactions.filter(i => currentPage && i.pageId !== currentPage.pageId).length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-semibold text-[#5A657D] uppercase tracking-wider mb-2">Other Pages</p>
            <ul className="space-y-1">
              {pageManifest.map((page, idx) => {
                const count = interactions.filter(i => i.pageId === page.pageId).length;
                if (count === 0 || idx === currentPageIndex) return null;
                return (
                  <li key={page.pageId} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#EDF1F5] text-xs text-[#5A657D]">
                    <span>Page {idx + 1}</span>
                    <span className="font-medium">{count} hotspot{count !== 1 ? 's' : ''}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
