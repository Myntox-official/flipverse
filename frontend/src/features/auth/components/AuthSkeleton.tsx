import React from 'react';
import { AuthModalMode } from '../../../types/auth.types';

export interface AuthSkeletonProps {
  mode?: AuthModalMode;
}

export const AuthSkeleton: React.FC<AuthSkeletonProps> = ({ mode = 'signin' }) => {
  return (
    <div
      className="w-full space-y-5 animate-pulse"
      aria-label="Loading authentication form"
      aria-busy="true"
    >

      <div className="space-y-2.5">
        <div className="h-11 w-full rounded-lg bg-[#EDF1F5] border border-[#DCE3EC]" />
        <div className="h-11 w-full rounded-lg bg-[#EDF1F5] border border-[#DCE3EC]" />
      </div>

      <div className="flex items-center gap-3 py-0.5">
        <div className="h-px flex-1 bg-[#DCE3EC]" />
        <div className="h-3 w-32 rounded-lg bg-[#EDF1F5]" />
        <div className="h-px flex-1 bg-[#DCE3EC]" />
      </div>

      {mode === 'signup' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="h-3.5 w-16 rounded-lg bg-[#DCE3EC]" />
            <div className="h-11 w-full rounded-lg bg-[#EDF1F5] border border-[#DCE3EC]" />
          </div>
          <div className="space-y-1.5">
            <div className="h-3.5 w-16 rounded-lg bg-[#DCE3EC]" />
            <div className="h-11 w-full rounded-lg bg-[#EDF1F5] border border-[#DCE3EC]" />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="h-3.5 w-24 rounded-lg bg-[#DCE3EC]" />
        <div className="h-11 w-full rounded-lg bg-[#EDF1F5] border border-[#DCE3EC]" />
      </div>

      <div className="space-y-1.5">
        <div className="h-3.5 w-20 rounded-lg bg-[#DCE3EC]" />
        <div className="h-11 w-full rounded-lg bg-[#EDF1F5] border border-[#DCE3EC]" />
      </div>

      <div className="h-11 w-full rounded-lg bg-[#E0E8FF]" />
    </div>
  );
};
