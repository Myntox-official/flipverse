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

export interface AccordionSectionProps {
  isOpen: boolean;
  onToggle: () => void;
  title: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const AccordionSection: React.FC<AccordionSectionProps> = ({
  isOpen,
  onToggle,
  title,
  icon,
  children,
  className
}) => {
  return (
    <div
      className={cn(
        'rounded-lg border bg-[#FFFFFF] transition-colors duration-200 overflow-hidden',
        isOpen
          ? 'border-[#0145F2]/35 shadow-[0_6px_20px_rgba(1,69,242,0.06)]'
          : 'border-slate-200/80 hover:border-slate-300',
        className
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#0F172A] hover:bg-[#EDF1F5]/70 transition-colors active:bg-[#EEF3FF]/60"
      >
        <span className="flex items-center gap-2.5">
          {icon && (
            <span
              className={cn(
                'w-6 h-6 rounded-lg flex items-center justify-center transition-colors',
                isOpen ? 'bg-[#EEF3FF] text-[#0145F2]' : 'bg-[#EDF1F5] text-[#0145F2]'
              )}
            >
              {icon}
            </span>
          )}
          <span>{title}</span>
        </span>
        <motion.span
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className={cn('shrink-0', isOpen ? 'text-[#0145F2]' : 'text-[#64748B]')}
        >
          <ChevronDown className="w-4 h-4" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="accordion-section-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="px-3.5 pb-3.5 pt-2.5 space-y-3 border-t border-slate-200/75">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
