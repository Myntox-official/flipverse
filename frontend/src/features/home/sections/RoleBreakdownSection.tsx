import React from 'react';
import { BookOpenCheck, PenTool, Shield, Check } from 'lucide-react';
import { SectionContainer } from '../../../components/layout/SectionContainer';
import { Badge } from '../../../components/ui/Badge';
import { StaggerReveal } from '../../../components/motion/StaggerReveal';

const ROLES = [
  {
    id: 'viewer',
    title: 'Viewers',
    subtitle: 'Read, explore, and share on upgraded plans',
    icon: BookOpenCheck,
    bullets: [
      'Free plan starts with Viewer access and 3 lifetime ebook generations',
      'Standard Viewers unlock unlimited ebooks and up to 200 daily shares',
      'Enterprise Viewers read organization ebooks securely without edit privileges'
    ]
  },
  {
    id: 'editor',
    title: 'Editors',
    subtitle: 'Full authoring and publication control',
    icon: PenTool,
    bullets: [
      'Generate unlimited interactive 3D ebooks with hotspots and AI Q&A',
      'Edit titles, visibility controls, passcodes, and delete publications',
      'Collaborate inside Enterprise organizations as Editor members'
    ]
  },
  {
    id: 'admin',
    title: 'Enterprise Admins',
    subtitle: 'Single-admin organization governance',
    icon: Shield,
    bullets: [
      'Exclusive to Enterprise plan with 1 enforced Admin per organization',
      'Add organization Viewers and Editors, switch roles, and suspend members',
      'Control unlimited link and QR sharing alongside developer credentials'
    ]
  }
] as const;

export const RoleBreakdownSection: React.FC = () => {
  return (
    <SectionContainer
      id="security"
      className="bg-[#EDF1F5] border-b border-[#DCE3EC]"
      badge={
        <Badge variant="primary" size="sm">
          Role-Based Access Architecture
        </Badge>
      }
      title="Built for Viewers, Editors, and Enterprise Admins"
      description="Server-verified Plan and Role entitlements separate authoring, distribution, and single-admin organization governance."
    >
      <StaggerReveal className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8" itemClassName="h-full">
        {ROLES.map(({ id, title, subtitle, icon: Icon, bullets }) => (
          <div
            key={id}
            className="h-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg p-7 sm:p-8 shadow-card hover:border-[#0145F2]/50 hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between gap-6"
          >
            <div className="space-y-5">
              <div className="w-12 h-12 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center">
                <Icon className="w-6 h-6" />
              </div>

              <div className="space-y-1">
                <h3 className="text-xl font-extrabold text-[#0A1128]">{title}</h3>
                <p className="text-xs font-semibold text-[#5A657D]">{subtitle}</p>
              </div>

              <ul className="space-y-3 pt-1">
                {bullets.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-[#5A657D]">
                    <span className="w-5 h-5 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="leading-snug text-[#0A1128]">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </StaggerReveal>
    </SectionContainer>
  );
};
