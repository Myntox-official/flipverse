import React from 'react';
import { cn } from '../../utils/cn';

export interface PageShellProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  withAmbientLight?: boolean;
}

export const PageShell: React.FC<PageShellProps> = ({
  children,
  withAmbientLight = true,
  className,
  ...props
}) => {
  return (
    <div
      className={cn(
        'min-h-screen w-full bg-[#EDF1F5] text-[#0A1128] font-sans selection:bg-[#E0E8FF] selection:text-[#0145F2] relative overflow-x-hidden',
        className
      )}
      {...props}
    >
      {withAmbientLight && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 opacity-60"
          style={{
            backgroundImage: 'radial-gradient(#DCE3EC 1px, transparent 1px)',
            backgroundSize: '28px 28px'
          }}
        />
      )}
      <div className="relative z-10 flex flex-col min-h-screen">{children}</div>
    </div>
  );
};
