import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Link, Image as ImageIcon, Type, Video, Volume2, Globe, ExternalLink } from 'lucide-react';
import { useEditorStore } from '../../stores/useEditorStore';
import { api } from '../../services/api';
import type { FlipbookInteraction, InteractionType } from '../../types';
import { getErrorMessage } from '../../utils/errors';

interface FieldSpec {
  key: string;
  label: string;
  inputType: 'text' | 'url' | 'textarea';
  placeholder: string;
}

const FIELD_SPECS: Record<InteractionType, FieldSpec[]> = {
  link: [
    { key: 'url', label: 'URL', inputType: 'url', placeholder: 'https://example.com' },
    { key: 'label', label: 'Button Label', inputType: 'text', placeholder: 'Click here' },
  ],
  image: [
    { key: 'url', label: 'Image URL', inputType: 'url', placeholder: 'https://…/image.png' },
    { key: 'alt', label: 'Alt Text', inputType: 'text', placeholder: 'Describe the image' },
    { key: 'caption', label: 'Caption', inputType: 'text', placeholder: 'Optional caption' },
  ],
  text: [
    { key: 'text', label: 'Content', inputType: 'textarea', placeholder: 'Enter your text…' },
  ],
  video: [
    { key: 'url', label: 'Video URL', inputType: 'url', placeholder: 'https://…/video.mp4 or YouTube' },
    { key: 'label', label: 'Label', inputType: 'text', placeholder: 'Watch video' },
  ],
  audio: [
    { key: 'url', label: 'Audio URL', inputType: 'url', placeholder: 'https://…/audio.mp3' },
    { key: 'label', label: 'Label', inputType: 'text', placeholder: 'Listen' },
  ],
  web: [
    { key: 'url', label: 'Embed URL', inputType: 'url', placeholder: 'https://example.com/embed' },
    { key: 'label', label: 'Label', inputType: 'text', placeholder: 'Open site' },
  ],
};

const TYPE_ICONS: Record<InteractionType, React.ReactNode> = {
  link: <Link size={14} />,
  image: <ImageIcon size={14} />,
  text: <Type size={14} />,
  video: <Video size={14} />,
  audio: <Volume2 size={14} />,
  web: <Globe size={14} />,
};

export const InteractionPayloadEditor: React.FC = () => {
  const { selectedInteractionId, interactions, updateInteractionLocal, ebookId } = useEditorStore(
    useShallow(s => ({
      selectedInteractionId: s.selectedInteractionId,
      interactions: s.interactions,
      updateInteractionLocal: s.updateInteractionLocal,
      ebookId: s.ebookId,
    }))
  );

  const interaction: FlipbookInteraction | undefined = selectedInteractionId
    ? interactions.find(i => i.id === selectedInteractionId)
    : undefined;

  if (!interaction) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-10 text-center px-4">
        <ExternalLink size={28} className="text-[#DCE3EC] mb-2" />
        <p className="text-xs text-[#5A657D]">Select a hotspot to edit its properties</p>
      </div>
    );
  }

  const fields = FIELD_SPECS[interaction.type] ?? [];

  const handleFieldChange = (key: string, value: string) => {
    const newPayload = { ...interaction.payload, [key]: value };
    updateInteractionLocal(interaction.id, { payload: newPayload }, true);
  };

  const handlePositionChange = async (field: 'xPct' | 'yPct' | 'wPct' | 'hPct', value: string) => {
    const num = parseFloat(value);
    if (isNaN(num)) return;
    updateInteractionLocal(interaction.id, { [field]: num });
    if (!ebookId) return;
    try {
      await api.updateInteraction(ebookId, interaction.id, { [field]: num });
    } catch (err: unknown) {
      console.error(getErrorMessage(err, "Operation failed"));
    }
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3 space-y-4">
      <div className="flex items-center gap-2 pb-2 border-b border-[#DCE3EC]">
        <span className="text-[#0145F2]">{TYPE_ICONS[interaction.type]}</span>
        <span className="text-sm font-semibold text-[#0A1128] capitalize">{interaction.type} Hotspot</span>
      </div>

      <div className="space-y-3">
        <p className="text-xs font-semibold text-[#5A657D] uppercase tracking-wider">Content</p>
        {fields.map(field => (
          <div key={field.key}>
            <label className="block text-xs text-[#5A657D] mb-1" htmlFor={`field-${field.key}`}>
              {field.label}
            </label>
            {field.inputType === 'textarea' ? (
              <textarea
                id={`field-${field.key}`}
                rows={4}
                className="w-full text-xs rounded-lg border border-[#DCE3EC] bg-white px-2.5 py-2 text-[#0A1128] placeholder-[#DCE3EC] focus:outline-none focus:border-[#0145F2] focus:ring-1 focus:ring-[#0145F2] resize-none"
                placeholder={field.placeholder}
                value={String(interaction.payload[field.key] ?? '')}
                onChange={e => handleFieldChange(field.key, e.target.value)}
              />
            ) : (
              <input
                id={`field-${field.key}`}
                type={field.inputType}
                className="w-full text-xs rounded-lg border border-[#DCE3EC] bg-white px-2.5 py-2 text-[#0A1128] placeholder-[#DCE3EC] focus:outline-none focus:border-[#0145F2] focus:ring-1 focus:ring-[#0145F2]"
                placeholder={field.placeholder}
                value={String(interaction.payload[field.key] ?? '')}
                onChange={e => handleFieldChange(field.key, e.target.value)}
              />
            )}
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <p className="text-xs font-semibold text-[#5A657D] uppercase tracking-wider">Position & Size</p>
        <div className="grid grid-cols-2 gap-2">
          {(['xPct', 'yPct', 'wPct', 'hPct'] as const).map(field => (
            <div key={field}>
              <label className="block text-xs text-[#5A657D] mb-1" htmlFor={`pos-${field}`}>
                {field === 'xPct' ? 'X (%)' : field === 'yPct' ? 'Y (%)' : field === 'wPct' ? 'Width (%)' : 'Height (%)'}
              </label>
              <input
                id={`pos-${field}`}
                type="number"
                min={field === 'wPct' || field === 'hPct' ? 2 : 0}
                max={100}
                step={0.5}
                className="w-full text-xs rounded-lg border border-[#DCE3EC] bg-white px-2.5 py-2 text-[#0A1128] focus:outline-none focus:border-[#0145F2] focus:ring-1 focus:ring-[#0145F2]"
                value={Number(interaction[field]).toFixed(1)}
                onChange={e => void handlePositionChange(field, e.target.value)}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
