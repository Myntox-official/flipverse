import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Clock,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  User,
  X
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo';
import { Button } from '../components/ui/Button';
import { FlipbookViewer } from '../components/FlipbookViewer/FlipbookViewer';
import { TurnstileWidget } from '../components/Common/TurnstileWidget';
import { useRbacContext } from '../features/auth';
import { rbacApi, authFetch, type ResolveShareResponse } from '../services/rbacApi';
import { api } from '../services/api';
import type { Collection, Flipbook, LeadFormConfig } from '../types';

export interface ShareReaderPageProps {
  token: string;
  embedded?: boolean;
  onGoHome: () => void;
  onRequireLogin: (returnToPath: string) => void;
}

export const ShareReaderPage: React.FC<ShareReaderPageProps> = ({
  token,
  embedded = false,
  onGoHome,
  onRequireLogin
}) => {
  const { isSignedIn, role } = useRbacContext();
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<ResolveShareResponse | null>(null);
  const [passcode, setPasscode] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [leadGateOpen, setLeadGateOpen] = useState(false);
  const [leadSubmitted, setLeadSubmitted] = useState(false);
  const [leadFieldValues, setLeadFieldValues] = useState<Record<string, string>>({});
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [collectionShare, setCollectionShare] = useState<{ collection: Collection; books: Flipbook[]; selectedBook: Flipbook | null } | null>(null);
  const leadGateTriggered = useRef(false);

  const loadShare = useCallback(async () => {
    setLoading(true);
    setCollectionShare(null);
    try {
      const unifiedRes = await authFetch(`/api/public/shares/${encodeURIComponent(token)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });

      if (unifiedRes.ok) {
        const payload = (await unifiedRes.json()) as {
          resourceType?: 'ebook' | 'chapter' | 'collection';
          requiresPasscode?: boolean;
          flipbook?: Flipbook;
          collection?: Collection;
          books?: Flipbook[];
          shareLink?: ResolveShareResponse['shareLink'] & { allowEmbed?: boolean };
        };
        if (embedded && payload.shareLink && payload.shareLink.allowEmbed === false) {
          setState({
            ok: false,
            code: 'ACCESS_DENIED',
            message: 'Embedding is disabled for this share link.'
          });
          return;
        }
        if (payload.requiresPasscode) {
          setState({ ok: false, code: 'PASSCODE_REQUIRED', shareLink: payload.shareLink });
          return;
        }
        if (payload.resourceType === 'collection' && payload.collection) {
          setCollectionShare({
            collection: payload.collection,
            books: payload.books || [],
            selectedBook: null
          });
          setState({ ok: true, shareLink: payload.shareLink });
          return;
        }
        if (payload.flipbook) {
          const allowDownload = Boolean(payload.shareLink?.allowDownload ?? payload.flipbook.allowDownload ?? true);
          const allowPrint = Boolean(payload.shareLink?.allowPrint ?? payload.flipbook.allowPrint ?? true);
          setState({
            ok: true,
            flipbook: payload.flipbook,
            shareLink: payload.shareLink,
            permissions: {
              allowDownload,
              allowPrint,
              allowAiAssistant: Boolean(payload.flipbook.allowAiAssistant ?? true)
            }
          });
          return;
        }
      } else if (unifiedRes.status === 401) {
        const errBody = (await unifiedRes.json().catch(() => ({}))) as { code?: string; message?: string; error?: string };
        const codeUpper = (errBody.code || '').toUpperCase();
        if (codeUpper === 'AUTH_REQUIRED' || codeUpper === 'LOGIN_REQUIRED') {
          setState({
            ok: false,
            code: 'LOGIN_REQUIRED',
            message: errBody.message || errBody.error || 'Sign in to open this shared publication.'
          });
          return;
        }
        setState({
          ok: false,
          code: 'PASSCODE_REQUIRED',
          message: errBody.message || errBody.error
        });
        return;
      } else if (unifiedRes.status === 403) {
        const errBody = (await unifiedRes.json().catch(() => ({}))) as { message?: string; error?: string };
        setState({
          ok: false,
          code: 'ACCESS_DENIED',
          message: errBody.message || errBody.error || 'Access restricted — your account is not authorized for this share link.'
        });
        return;
      } else if (unifiedRes.status === 410) {
        const errBody = (await unifiedRes.json().catch(() => ({}))) as { message?: string; error?: string };
        setState({
          ok: false,
          code: 'EXPIRED',
          message: errBody.message || errBody.error || 'This share link has expired, been revoked, or reached its view limit.'
        });
        return;
      } else if (unifiedRes.status === 429) {
        const errBody = (await unifiedRes.json().catch(() => ({}))) as { message?: string; error?: string };
        setState({
          ok: false,
          code: 'RATE_LIMITED',
          message: errBody.message || errBody.error || 'Too many attempts. Please wait a few minutes and try again.'
        });
        return;
      } else if (unifiedRes.status >= 500) {
        setState({
          ok: false,
          code: 'SERVER_ERROR',
          message: 'Temporary connection issue while loading this publication.'
        });
        return;
      }

      const res = await rbacApi.resolveShareToken(token);
      setState(res);
    } catch (err: unknown) {
      setState({
        ok: false,
        code: 'SERVER_ERROR',
        error: err instanceof Error ? err.message : 'Temporary connection issue. Please retry.'
      });
    } finally {
      setLoading(false);
    }
  }, [token, embedded]);

  useEffect(() => {
    void loadShare();
  }, [loadShare, isSignedIn]);

  useEffect(() => {
    if (leadGateTriggered.current || leadSubmitted) return;
    const lfc = state?.ok ? state.flipbook?.leadFormConfig : undefined;
    if (!lfc?.enabled) return;
    if ((lfc.triggerPage ?? 1) <= 1) {
      leadGateTriggered.current = true;
      setLeadGateOpen(true);
    }
  }, [state, leadSubmitted]);

  const handlePageChange = useCallback((page: number) => {
    setCurrentPage(page);
    if (leadGateTriggered.current || leadSubmitted) return;
    const lfc = state?.flipbook?.leadFormConfig;
    if (!lfc?.enabled) return;
    const triggerPage = lfc.triggerPage ?? 1;
    if (page >= triggerPage) {
      leadGateTriggered.current = true;
      setLeadGateOpen(true);
    }
  }, [state, leadSubmitted]);

  const handleLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (leadSubmitting) return;
    const fields = state?.flipbook?.leadFormConfig?.fields || [];
    const emailField = fields.find((f) => f.type === 'email');
    const nameField = fields.find((f) => f.id === 'full_name' || f.label.toLowerCase().includes('name'));
    const resolvedEmail = (emailField ? leadFieldValues[emailField.id] : leadFieldValues.email || '').trim();
    const resolvedName = (nameField ? leadFieldValues[nameField.id] : leadFieldValues.full_name || '').trim();
    const customFields: Record<string, string> = {};
    for (const f of fields) {
      const val = (leadFieldValues[f.id] ?? '').trim();
      if (val && f.id !== emailField?.id && f.id !== nameField?.id) {
        customFields[f.label || f.id] = val;
      }
    }
    if (!resolvedEmail && Object.keys(customFields).length === 0) return;

    setLeadSubmitting(true);
    setLeadError(null);
    try {
      await api.submitSharedLead(token, {
        email: resolvedEmail || undefined,
        fullName: resolvedName || undefined,
        pageNumber: currentPage,
        customFields: Object.keys(customFields).length > 0 ? customFields : undefined
      });
      setLeadSubmitted(true);
      setLeadGateOpen(false);
    } catch (err: unknown) {
      setLeadError(err instanceof Error ? err.message : 'Submission failed. Please try again.');
    } finally {
      setLeadSubmitting(false);
    }
  };

  const handleLeadSkip = () => {
    const lfc = state?.flipbook?.leadFormConfig;
    if (lfc?.allowSkip) {
      setLeadGateOpen(false);
      setLeadSubmitted(true);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim() || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const unifiedRes = await authFetch(`/api/public/shares/${encodeURIComponent(token)}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode })
      });

      if (unifiedRes.ok) {
        const data = (await unifiedRes.json()) as {
          shareLink?: { allowDownload?: boolean; allowPrint?: boolean };
          ebook?: Flipbook;
          collection?: Collection;
          books?: Flipbook[];
        };
        if (data.collection) {
          setCollectionShare({
            collection: data.collection,
            books: data.books || [],
            selectedBook: null
          });
          setState({ ok: true });
          setPasscode('');
          return;
        }
        if (data.ebook) {
          const allowDownload = Boolean(data.shareLink?.allowDownload ?? data.ebook.allowDownload ?? true);
          const allowPrint = Boolean(data.shareLink?.allowPrint ?? data.ebook.allowPrint ?? true);
          setState({
            ok: true,
            flipbook: data.ebook,
            permissions: {
              allowDownload,
              allowPrint,
              allowAiAssistant: Boolean(data.ebook.allowAiAssistant ?? true)
            }
          });
          setPasscode('');
          return;
        }
      } else if (unifiedRes.status === 410) {
        const errBody = (await unifiedRes.json().catch(() => ({}))) as { error?: string; message?: string };
        setState({
          ok: false,
          code: 'REVOKED',
          message: errBody.message || errBody.error || 'This share link has expired or been revoked.'
        });
        return;
      } else if (unifiedRes.status !== 404) {
        const errBody = (await unifiedRes.json().catch(() => ({}))) as { error?: string; message?: string };
        setUnlockError(errBody.message || errBody.error || 'Incorrect passcode. Please try again.');
        return;
      }

      const res = await rbacApi.verifySharePasscode(token, passcode);
      if (res.ok && res.flipbook) {
        setState(res);
        setPasscode('');
      } else {
        setUnlockError(res.message || res.error || 'Incorrect passcode. Please try again.');
      }
    } catch (err: unknown) {
      setUnlockError(err instanceof Error ? err.message : 'Verification failed. Please try again.');
    } finally {
      setUnlocking(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#EDF1F5] flex flex-col items-center justify-center p-6">
        <div className="w-11 h-11 border-4 border-[#0145F2] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm font-medium text-[#5A657D]">Opening publication...</p>
      </div>
    );
  }

  if (collectionShare) {
    if (collectionShare.selectedBook) {
      return (
        <div className="w-screen h-screen flex flex-col bg-[#EDF1F5] overflow-hidden">
          <header className="h-14 shrink-0 bg-[#FFFFFF] border-b border-[#E2E8F0] px-4 sm:px-6 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setCollectionShare((prev) => (prev ? { ...prev, selectedBook: null } : null))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#EDF1F5] hover:bg-[#EEF3FF] text-[#0F172A] transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to {collectionShare.collection.name}</span>
            </button>
            <h1 className="text-sm font-bold text-[#0F172A] truncate">{collectionShare.selectedBook.title}</h1>
          </header>
          <div className="flex-1 min-h-0">
            <FlipbookViewer flipbook={collectionShare.selectedBook} readerMode="shared" shareToken={token} />
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#EDF1F5] p-6 sm:p-10">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0145F2] bg-[#EEF3FF] px-2.5 py-1 rounded">
                Shared Collection
              </span>
              <h1 className="text-2xl font-extrabold text-[#0F172A] mt-2">{collectionShare.collection.name}</h1>
              <p className="text-xs text-[#475569] mt-1">{collectionShare.books.length} shared publication(s)</p>
            </div>
            <button
              type="button"
              onClick={onGoHome}
              className="px-4 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-bold text-[#0F172A] hover:border-[#0145F2]"
            >
              Flipverse Home
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {collectionShare.books.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  void api.getFlipbookById(b.id).then((full) => {
                    setCollectionShare((prev) => (prev ? { ...prev, selectedBook: full } : null));
                  }).catch(() => {
                    setCollectionShare((prev) => (prev ? { ...prev, selectedBook: b } : null));
                  });
                }}
                className="text-left bg-[#FFFFFF] border border-[#E2E8F0] hover:border-[#0145F2] rounded-lg p-4 space-y-3 transition shadow-sm"
              >
                <div className="aspect-[16/10] rounded-lg bg-[#EDF1F5] flex items-center justify-center overflow-hidden">
                  {b.thumbnailUrl ? (
                    <img src={b.thumbnailUrl} alt={b.title} className="h-full object-contain" />
                  ) : (
                    <BookOpen className="w-8 h-8 text-[#0145F2]" />
                  )}
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#0F172A] truncate">{b.title}</h2>
                  <p className="text-xs text-[#475569] mt-0.5">{b.views ?? 0} views</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (state?.ok && state.flipbook) {
    const perms = state.permissions || {
      allowDownload: state.flipbook.allowDownload ?? true,
      allowPrint: state.flipbook.allowPrint ?? true,
      allowAiAssistant: state.flipbook.allowAiAssistant ?? true
    };

    const effectiveFlipbook = {
      ...state.flipbook,
      allowDownload: perms.allowDownload,
      allowPrint: perms.allowPrint,
      allowAiAssistant: perms.allowAiAssistant,
      settings: {
        ...state.flipbook.settings,
        navigation: {
          ...state.flipbook.settings.navigation,
          allowDownload: perms.allowDownload,
          allowPrint: perms.allowPrint
        }
      }
    };

    return (
      <div className="h-screen w-screen flex flex-col bg-[#EDF1F5] overflow-hidden">
        {!embedded && (
          <header className="h-14 shrink-0 bg-[#FFFFFF] border-b border-[#DCE3EC] px-4 sm:px-6 flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo size="sm" onClick={onGoHome} />
              <div className="h-5 w-px bg-[#DCE3EC] hidden sm:block" />
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-[#0A1128] truncate">
                  {effectiveFlipbook.title}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#E0E8FF] text-[#0145F2]">
                <BookOpen className="w-3.5 h-3.5" />
                {state.shareLink?.requireLogin ? 'Verified Reader' : 'Direct Shared Read'}
              </span>
              {isSignedIn && role && (
                <span className="hidden md:inline-flex px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider bg-[#EDF1F5] border border-[#DCE3EC] text-[#5A657D]">
                  {role}
                </span>
              )}
              <button
                type="button"
                onClick={onGoHome}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EDF1F5] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Flipverse
              </button>
            </div>
          </header>
        )}

        <div className="flex-1 min-h-0 relative">
          <FlipbookViewer
            flipbook={effectiveFlipbook}
            readerMode="shared"
            shareToken={token}
            allowAiAssistant={perms.allowAiAssistant}
            onPageChange={handlePageChange}
          />

          {leadGateOpen && (
            <div className="absolute inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
              <div className="bg-white rounded-lg border border-[#DCE3EC] shadow-2xl w-full max-w-sm p-6 space-y-5">
                <div className="flex items-start justify-between">
                  <div className="space-y-1">
                    <h2 className="text-lg font-bold text-[#0A1128]">
                      {state.flipbook?.leadFormConfig?.title ?? 'Continue Reading'}
                    </h2>
                    <p className="text-xs text-[#5A657D]">
                      {state.flipbook?.leadFormConfig?.description ?? 'Enter your details to keep reading.'}
                    </p>
                  </div>
                  {state.flipbook?.leadFormConfig?.allowSkip && (
                    <button
                      type="button"
                      onClick={handleLeadSkip}
                      aria-label="Skip"
                      className="p-1 rounded text-[#5A657D] hover:text-[#0A1128]"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>

                <form onSubmit={e => void handleLeadSubmit(e)} className="space-y-3">
                  {(state.flipbook?.leadFormConfig?.fields?.length
                    ? state.flipbook.leadFormConfig.fields
                    : [
                        { id: 'full_name', label: 'Full Name', type: 'text' as const, required: false },
                        { id: 'email', label: 'Email', type: 'email' as const, required: true }
                      ]
                  ).map((field) => (
                    <div key={field.id}>
                      <label className="block text-xs font-semibold text-[#5A657D] mb-1" htmlFor={`lead-${field.id}`}>
                        {field.label}
                        {field.required && <span className="text-red-500 ml-0.5">*</span>}
                      </label>
                      <div className="relative">
                        {field.type === 'email' && (
                          <Mail size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5A657D] pointer-events-none" />
                        )}
                        {(field.id === 'full_name' || field.label.toLowerCase().includes('name')) && (
                          <User size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5A657D] pointer-events-none" />
                        )}
                        <input
                          id={`lead-${field.id}`}
                          type={field.type}
                          required={field.required}
                          value={leadFieldValues[field.id] ?? ''}
                          onChange={e =>
                            setLeadFieldValues(prev => ({ ...prev, [field.id]: e.target.value }))
                          }
                          placeholder={field.label}
                          className={`w-full ${
                            field.type === 'email' || field.id === 'full_name' || field.label.toLowerCase().includes('name')
                              ? 'pl-9'
                              : 'pl-3'
                          } pr-3 py-2.5 text-sm rounded-lg border border-[#DCE3EC] text-[#0A1128] placeholder-[#94A3B8] focus:outline-none focus:border-[#0145F2] focus:ring-2 focus:ring-[#E0E8FF]`}
                        />
                      </div>
                    </div>
                  ))}

                  {leadError && (
                    <p className="text-xs text-red-500">{leadError}</p>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    className="w-full"
                    isLoading={leadSubmitting}
                    disabled={leadSubmitting}
                  >
                    {state.flipbook?.leadFormConfig?.submitButtonLabel ?? 'Continue Reading'}
                  </Button>

                  {state.flipbook?.leadFormConfig?.allowSkip && (
                    <button
                      type="button"
                      onClick={handleLeadSkip}
                      className="w-full text-xs text-[#5A657D] hover:text-[#0A1128] text-center py-1"
                    >
                      Skip for now
                    </button>
                  )}
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (state?.code === 'PASSCODE_REQUIRED' || state?.requirePasscode) {
    return (
      <div className="min-h-screen bg-[#EDF1F5] flex flex-col">
        <header className="h-16 bg-[#FFFFFF] border-b border-[#DCE3EC] px-6 flex items-center justify-between">
          <BrandLogo size="sm" onClick={onGoHome} />
          <button
            type="button"
            onClick={onGoHome}
            className="text-xs font-semibold text-[#5A657D] hover:text-[#0145F2] transition"
          >
            Back to Flipverse
          </button>
        </header>
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#E0E8FF] text-[#0145F2]">
                <ShieldCheck className="w-3.5 h-3.5" />
                No Account Required
              </span>
              <h2 className="text-xl font-extrabold text-[#0A1128]">
                {state.title || 'Passcode Protected Publication'}
              </h2>
              <p className="text-xs sm:text-sm text-[#5A657D]">
                Enter the passcode shared by the publisher to read this ebook directly.
              </p>
            </div>
            <form onSubmit={handlePasscodeSubmit} className="space-y-3.5 text-left">
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter publication passcode..."
                autoFocus
                className="w-full px-4 py-3 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-sm text-[#0A1128] focus:outline-none focus:border-[#0145F2] focus:ring-4 focus:ring-[#E0E8FF]"
              />
              <TurnstileWidget onVerify={setTurnstileToken} />
              {unlockError && (
                <p className="text-xs font-medium text-red-600" data-turnstile={turnstileToken ? '1' : '0'}>
                  {unlockError}
                </p>
              )}
              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full"
                isLoading={unlocking}
                disabled={!passcode.trim() || unlocking}
              >
                Unlock &amp; Read Now
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (state?.code === 'LOGIN_REQUIRED' || state?.requireLogin) {
    const returnToPath = `/s/${encodeURIComponent(token)}`;
    return (
      <div className="min-h-screen bg-[#EDF1F5] flex flex-col">
        <header className="h-16 bg-[#FFFFFF] border-b border-[#DCE3EC] px-6 flex items-center justify-between">
          <BrandLogo size="sm" onClick={onGoHome} />
        </header>
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-5">
            <div className="w-14 h-14 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/15 text-[#0145F2] flex items-center justify-center mx-auto">
              <BookOpen className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-extrabold text-[#0A1128]">
                {state.title || 'Member Sign In Required'}
              </h2>
              <p className="text-xs sm:text-sm text-[#5A657D] leading-relaxed">
                This publication is shared with authorized readers only. Sign in and we&apos;ll bring you straight back to read it.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              className="w-full"
              onClick={() => onRequireLogin(returnToPath)}
            >
              Sign In to Read
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const isExpiredOrRevoked = state?.code === 'EXPIRED' || state?.code === 'REVOKED' || state?.code === 'VIEW_LIMIT_REACHED';
  const Icon = isExpiredOrRevoked ? Clock : state?.code === 'ACCESS_DENIED' || state?.code === 'FORBIDDEN' ? ShieldAlert : AlertTriangle;

  return (
    <div className="min-h-screen bg-[#EDF1F5] flex flex-col">
      <header className="h-16 bg-[#FFFFFF] border-b border-[#DCE3EC] px-6 flex items-center justify-between">
        <BrandLogo size="sm" onClick={onGoHome} />
      </header>
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] text-[#0145F2] flex items-center justify-center mx-auto">
            <Icon className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-extrabold text-[#0A1128]">
              {state?.code === 'REVOKED'
                ? 'Share Link Revoked'
                : state?.code === 'EXPIRED' || state?.code === 'VIEW_LIMIT_REACHED'
                  ? 'Share Link Expired'
                  : state?.code === 'RATE_LIMITED'
                    ? 'Too Many Attempts'
                    : state?.code === 'ACCESS_DENIED'
                      ? 'Reader Access Restricted'
                      : state?.code === 'SERVER_ERROR'
                        ? 'Temporarily Unable to Load'
                        : 'Publication Unavailable'}
            </h2>
            <p className="text-xs sm:text-sm text-[#5A657D] leading-relaxed">
              {state?.message ||
                state?.error ||
                (state?.code === 'SERVER_ERROR'
                  ? 'The server encountered a temporary error. Please retry.'
                  : 'This link is no longer active or you do not have permission to view it.')}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            {state?.code === 'SERVER_ERROR' && (
              <Button variant="primary" size="md" onClick={() => void loadShare()}>
                Retry
              </Button>
            )}
            <Button variant="outline" size="md" onClick={onGoHome}>
              Return to Flipverse
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
