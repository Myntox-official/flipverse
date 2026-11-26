import React from 'react';
import { useAccessControl } from '../hooks/useAccessControl';
import type { Permission } from '../types/auth.types';

export interface PermissionGateProps {
  permission: Permission;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

export const PermissionGate: React.FC<PermissionGateProps> = ({
  permission,
  children,
  fallback = null
}) => {
  const { can } = useAccessControl();
  if (!can(permission)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
};
