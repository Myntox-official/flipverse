import { useEffect } from 'react';

/**
 * Guards accidental tab close or reload when an editor/form has unsaved mutations.
 */
export function useUnsavedChanges(isDirty: boolean, message = 'You have unsaved changes. Leave without saving?'): void {
  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = message;
      return message;
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty, message]);
}
