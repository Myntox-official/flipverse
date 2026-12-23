const ACTIVE_WORKSPACE_KEY = 'flipverse.activeWorkspaceId';

export function getActiveWorkspaceId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_WORKSPACE_KEY);
  } catch {
    return null;
  }
}

export function setActiveWorkspaceId(workspaceId: string | null): void {
  try {
    if (workspaceId) {
      window.localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId);
    } else {
      window.localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
    }
  } catch {
    return;
  }
}

export function buildWorkspaceHeaders(
  token: string | null,
  extra?: HeadersInit
): Headers {
  const headers = new Headers(extra);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const wsId = getActiveWorkspaceId();
  if (wsId) {
    headers.set('X-Workspace-Id', wsId);
    headers.set('X-Org-Id', wsId);
  }
  return headers;
}

export function switchWorkspaceAndResetCaches(
  workspaceId: string | null,
  clearCaches: () => void,
  abortActiveRequests: () => void
): void {
  abortActiveRequests();
  setActiveWorkspaceId(workspaceId);
  clearCaches();
}
