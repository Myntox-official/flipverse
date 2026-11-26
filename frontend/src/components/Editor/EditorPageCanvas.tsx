import React, { useCallback, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore } from '../../stores/useEditorStore';
import { api } from '../../services/api';
import type { FlipbookInteraction, InteractionType } from '../../types';
import { getErrorMessage } from '../../utils/errors';

interface DragState {
  id: string;
  startX: number;
  startY: number;
  origXPct: number;
  origYPct: number;
  mode: 'move' | 'resize';
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

const INTERACTION_COLORS: Record<InteractionType, string> = {
  link: 'border-blue-400 bg-blue-400/20',
  image: 'border-green-400 bg-green-400/20',
  text: 'border-purple-400 bg-purple-400/20',
  video: 'border-red-400 bg-red-400/20',
  audio: 'border-yellow-400 bg-yellow-400/20',
  web: 'border-indigo-400 bg-indigo-400/20',
};

const INTERACTION_LABELS: Record<InteractionType, string> = {
  link: 'LNK',
  image: 'IMG',
  text: 'TXT',
  video: 'VID',
  audio: 'AUD',
  web: 'WEB',
};

interface EditorPageCanvasProps {
  pageImageUrl: string | null;
  pageLabel: string;
}

export const EditorPageCanvas: React.FC<EditorPageCanvasProps> = ({ pageImageUrl, pageLabel }) => {
  const {
    ebookId,
    activeTool,
    setActiveTool,
    selectedInteractionId,
    setSelectedInteractionId,
    interactions,
    pageManifest,
    currentPageIndex,
    zoomLevel,
    addInteractionLocal,
    updateInteractionLocal,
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
      zoomLevel: s.zoomLevel,
      addInteractionLocal: s.addInteractionLocal,
      updateInteractionLocal: s.updateInteractionLocal,
    }))
  );

  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const currentPage = pageManifest[currentPageIndex];
  const pageInteractions = currentPage
    ? interactions.filter(i => i.pageId === currentPage.pageId)
    : [];

  const getPct = useCallback((e: React.MouseEvent): { xPct: number; yPct: number } | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      xPct: clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100),
      yPct: clamp(((e.clientY - rect.top) / rect.height) * 100, 0, 100),
    };
  }, []);

  const handleCanvasClick = useCallback(async (e: React.MouseEvent) => {
    if (!activeTool || !ebookId || !currentPage || isDragging) return;
    const pct = getPct(e);
    if (!pct) return;

    setActiveTool(null);
    try {
      const created = await api.createInteraction(ebookId, {
        pageId: currentPage.pageId,
        type: activeTool,
        xPct: pct.xPct - 5,
        yPct: pct.yPct - 3,
        wPct: 10,
        hPct: 6,
        zIndex: pageInteractions.length + 1,
        payload: {},
      });
      addInteractionLocal(created);
      setSelectedInteractionId(created.id);
    } catch (err: unknown) {
      console.error(getErrorMessage(err, "Operation failed"));
    }
  }, [activeTool, ebookId, currentPage, isDragging, getPct, pageInteractions.length, addInteractionLocal, setActiveTool, setSelectedInteractionId]);

  const handleHotspotMouseDown = useCallback((e: React.MouseEvent, interaction: FlipbookInteraction) => {
    e.stopPropagation();
    setSelectedInteractionId(interaction.id);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      id: interaction.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: interaction.xPct,
      origYPct: interaction.yPct,
      mode: 'move',
    };
    setIsDragging(false);
  }, [setSelectedInteractionId]);

  const handleResizeMouseDown = useCallback((e: React.MouseEvent, interaction: FlipbookInteraction) => {
    e.stopPropagation();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      id: interaction.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: interaction.wPct,
      origYPct: interaction.hPct,
      mode: 'resize',
    };
    setIsDragging(true);
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const dxPct = ((e.clientX - dragRef.current.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - dragRef.current.startY) / rect.height) * 100;

    if (Math.abs(dxPct) > 0.5 || Math.abs(dyPct) > 0.5) setIsDragging(true);

    const interaction = interactions.find(i => i.id === dragRef.current?.id);
    if (!interaction) return;

    if (dragRef.current.mode === 'move') {
      updateInteractionLocal(dragRef.current.id, {
        xPct: clamp(dragRef.current.origXPct + dxPct, 0, 100 - interaction.wPct),
        yPct: clamp(dragRef.current.origYPct + dyPct, 0, 100 - interaction.hPct),
      });
    } else {
      updateInteractionLocal(dragRef.current.id, {
        wPct: clamp(dragRef.current.origXPct + dxPct, 4, 60),
        hPct: clamp(dragRef.current.origYPct + dyPct, 3, 40),
      });
    }
  }, [interactions, updateInteractionLocal]);

  const handleMouseUp = useCallback(() => {
    if (dragRef.current && isDragging) {
      updateInteractionLocal(dragRef.current.id, {}, true);
    }
    dragRef.current = null;
    setTimeout(() => setIsDragging(false), 10);
  }, [isDragging, updateInteractionLocal]);

  const canvasClass = activeTool
    ? 'cursor-crosshair'
    : isDragging
      ? 'cursor-grabbing'
      : 'cursor-default';

  const rotation = currentPage?.rotation ?? 0;

  return (
    <div className="relative flex flex-col items-center justify-center w-full h-full bg-[#EDF1F5] select-none overflow-auto p-2">
      <div
        ref={canvasRef}
        className={`relative w-full max-w-2xl mx-auto shadow-2xl rounded-lg overflow-hidden bg-white transition-transform duration-150 ${canvasClass}`}
        style={{
          aspectRatio: '1 / 1.414',
          transform: `scale(${zoomLevel / 100})`,
          transformOrigin: 'center top',
        }}
        onClick={e => void handleCanvasClick(e)}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        role="img"
        aria-label={pageLabel}
      >
        {currentPage?.isBlank ? (
          <div className="w-full h-full flex items-center justify-center bg-white text-[#5A657D]">
            <span className="text-sm font-medium">{currentPage.label || 'Blank Page'}</span>
          </div>
        ) : pageImageUrl ? (
          <img
            src={pageImageUrl}
            alt={pageLabel}
            style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
            className="w-full h-full object-contain pointer-events-none transition-transform"
            draggable={false}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#DCE3EC]">
            <span className="text-sm">No preview</span>
          </div>
        )}

        {pageInteractions.map(interaction => {
          const isSelected = interaction.id === selectedInteractionId;
          const colorClass = INTERACTION_COLORS[interaction.type] ?? 'border-gray-400 bg-gray-400/20';

          return (
            <div
              key={interaction.id}
              onMouseDown={e => handleHotspotMouseDown(e, interaction)}
              style={{
                position: 'absolute',
                left: `${interaction.xPct}%`,
                top: `${interaction.yPct}%`,
                width: `${interaction.wPct}%`,
                height: `${interaction.hPct}%`,
                zIndex: interaction.zIndex,
              }}
              className={`border-2 rounded cursor-grab flex items-start justify-start p-0.5 ${colorClass} ${isSelected ? 'ring-2 ring-offset-1 ring-[#0145F2]' : ''}`}
            >
              <span className="text-[8px] font-bold leading-none opacity-80 select-none">
                {INTERACTION_LABELS[interaction.type]}
              </span>

              {isSelected && (
                <div
                  onMouseDown={e => handleResizeMouseDown(e, interaction)}
                  style={{ position: 'absolute', bottom: -4, right: -4 }}
                  className="w-3 h-3 bg-[#0145F2] rounded-sm cursor-se-resize border border-white"
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-2 text-xs text-[#5A657D]">{pageLabel}</div>
    </div>
  );
};
