import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';

export interface AccordionItem {
  id: string | number;
  title: React.ReactNode;
  content: React.ReactNode;
}

export interface AccordionProps {
  items: AccordionItem[];
  expandedId?: string | number | null;
  onToggle?: (id: string | number) => void;
  className?: string;
}

export const Accordion: React.FC<AccordionProps> = ({
  items,
  expandedId,
  onToggle,
  className
}) => {
  const [internalExpanded, setInternalExpanded] = React.useState<string | number | null>(items[0]?.id ?? null);

  const activeId = expandedId !== undefined ? expandedId : internalExpanded;

  const handleToggle = (id: string | number) => {
    if (onToggle) {
      onToggle(id);
    } else {
      setInternalExpanded(prev => (prev === id ? null : id));
    }
  };

  return (
    <div className={cn('space-y-3', className)}>
      {items.map(item => {
        const isOpen = activeId === item.id;
        return (
          <div
            key={item.id}
            className={cn(
              'rounded-lg border transition-all duration-200 overflow-hidden bg-[#FFFFFF]',
              isOpen
                ? 'border-[#0145F2] shadow-card'
                : 'border-[#DCE3EC] hover:border-[#0145F2]/40'
            )}
          >
            <button
              type="button"
              onClick={() => handleToggle(item.id)}
              className="w-full text-left p-5 flex items-center justify-between text-sm sm:text-base font-bold text-[#0A1128] hover:text-[#0145F2] transition"
              aria-expanded={isOpen}
            >
              <span className="pr-4">{item.title}</span>
              <motion.div
                animate={{ rotate: isOpen ? 180 : 0 }}
                transition={{ duration: 0.2, ease: 'easeInOut' }}
                className="flex-shrink-0 text-[#5A657D]"
              >
                <ChevronDown className="w-4 h-4" />
              </motion.div>
            </button>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  key="content"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: [0.04, 0.62, 0.23, 0.98] }}
                  className="overflow-hidden"
                >
                  <div className="px-5 pb-5 pt-3 text-xs sm:text-sm text-[#5A657D] leading-relaxed border-t border-[#DCE3EC]">
                    {item.content}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
};
