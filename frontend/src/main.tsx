import React from 'react';
import ReactDOM from 'react-dom/client';
import { ClerkProvider } from '@clerk/react';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { queryClient } from './lib/query-client';
import { flipverseClerkAppearance, flipverseClerkLocalization } from './features/auth/config/clerkAppearance';
import { RbacProvider } from './features/auth/hooks/useRbacContext';
import { RootErrorBoundary } from './components/Errors/ErrorBoundaries';
import { clientEnv } from './lib/env';
import './index.css';

if (!clientEnv.clerkPublishableKey) {
  throw new Error(
    'Missing VITE_CLERK_PUBLISHABLE_KEY. Add your Clerk Publishable Key to frontend/.env.'
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <ClerkProvider
        publishableKey={clientEnv.clerkPublishableKey}
        afterSignOutUrl="/"
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        appearance={flipverseClerkAppearance}
        localization={flipverseClerkLocalization}
      >
        <QueryClientProvider client={queryClient}>
          <RbacProvider>
            <App />
          </RbacProvider>
        </QueryClientProvider>
      </ClerkProvider>
    </RootErrorBoundary>
  </React.StrictMode>
);
