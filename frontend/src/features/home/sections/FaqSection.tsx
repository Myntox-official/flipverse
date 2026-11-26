import React from 'react';
import { BookOpen, HelpCircle, Lock, QrCode, ShieldCheck, Sparkles } from 'lucide-react';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { ScrollReveal } from '../../../components/motion/ScrollReveal';
import { AccordionApp } from '../../../components/watermelon/card-split-accordian';
import { FAQS_DATA } from '../data/faq.data';

const FAQ_ICONS = [BookOpen, QrCode, Lock, ShieldCheck, Sparkles, HelpCircle];

export const FaqSection: React.FC = () => {
  const accordionItems = FAQS_DATA.map((item, idx) => {
    const Icon = FAQ_ICONS[idx % FAQ_ICONS.length];
    return {
      id: idx + 1,
      title: item.q,
      icon: <Icon className="w-4 h-4 text-[#0145F2]" />,
      content: item.a
    };
  });

  return (
    <SectionContainer
      id="faq"
      className="bg-[#EDF1F5] border-b border-slate-200/80"
      badge={
        <Badge variant="primary" size="sm">
          Help &amp; Details
        </Badge>
      }
      title="Frequently Asked Questions"
      description="Everything you need to know about Flipverse flipbook generation, privacy, and publishing."
      containerClassName="max-w-5xl"
    >
      <ScrollReveal>
        <AccordionApp items={accordionItems} />
      </ScrollReveal>
    </SectionContainer>
  );
};
