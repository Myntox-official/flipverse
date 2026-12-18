import { QueryClient } from '@tanstack/react-query';
import { AppError } from './errors/appError';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 15 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: 'always',
      retry: (failureCount, error) => {
        if (error instanceof AppError && !error.retryable) return false;
        return failureCount < 1;
      }
    },
    mutations: {
      retry: 0
    }
  }
});

export const queryKeys = {
  auth: {
    access: (scope: string) => ['auth', 'access', scope] as const
  },
  ebooks: {
    all: ['ebooks'] as const,
    list: (scope: string, filters?: string) =>
      filters
        ? (['ebooks', 'list', scope, filters] as const)
        : (['ebooks', 'list', scope] as const),
    detail: (id: string) => ['ebooks', 'detail', id] as const,
    editor: (id: string) => ['ebooks', 'editor', id] as const
  },
  collections: {
    list: (scope: string) => ['collections', 'list', scope] as const
  },
  categories: {
    list: (scope: string) => ['categories', 'list', scope] as const
  },
  media: {
    list: (scope: string, kind: string) => ['media', 'list', scope, kind] as const
  },
  shares: {
    list: (type: string, id: string) => ['shares', 'list', type, id] as const
  },
  customDomains: {
    list: (id: string) => ['customDomains', 'list', id] as const
  },
  plans: {
    all: ['plans'] as const
  }
} as const;
