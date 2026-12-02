import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Plus,
  Printer,
  QrCode,
  Share2,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import type { AccessMode, Flipbook, VisibilityMode } from '../../types';
import { api } from '../../services/api';
import { rbacApi, type AccessGrantDTO, type ShareLinkDTO } from '../../services/rbacApi';
import { useAccessControl } from '../../hooks/useAccessControl';
import {
  computeShareLinkStatus,
  resolveEmbedTargetUrl,
  resolveShareTargetUrl,
  syncPolicyFromAccessMode,
  syncPolicyFromVisibility
} from '../../utils/shareAccessUtils';
import { SelectDropdown } from '../ui/Dropdown';
import { Toggle } from '../ui/Toggle';

interface PublishModalProps {
  flipbook: Flipbook;
  isOpen: boolean;
  onClose: () => void;
  onFlipbookUpdated?: (updated: Flipbook) => void;
}

type ModalTab = 'link' | 'qr' | 'access' | 'embed' | 'social';

export const PublishModal: React.FC<PublishModalProps> = ({
  flipbook,
  isOpen,
  onClose,
  onFlipbookUpdated
}) => {
  const { canShare, canEdit, quotas, plan, refreshAccess } = useAccessControl();
  const [activeTab, setActiveTab] = useState<ModalTab>('link');
  const [shareLinks, setShareLinks] = useState<ShareLinkDTO[]>([]);
  const [grants, setGrants] = useState<AccessGrantDTO[]>([]);
  const [selectedToken, setSelectedToken] = useState<string>(flipbook.defaultShareToken || '');
  const [loadingLinks, setLoadingLinks] = useState(false);

  const [visibility, setVisibility] = useState<VisibilityMode>(
    flipbook.visibility || (flipbook.status === 'draft' ? 'private' : 'unlisted')
  );
  const [accessMode, setAccessMode] = useState<AccessMode>(
    flipbook.accessMode ||
      (flipbook.visibility === 'restricted'
        ? 'grant_only'
        : flipbook.status === 'password'
          ? 'passcode'
          : 'public_link')
  );
  const [allowedOriginsInput, setAllowedOriginsInput] = useState<string>(
    (flipbook.allowedEmbedOrigins || []).join(', ')
  );
  const [requireLogin, setRequireLogin] = useState<boolean>(flipbook.visibility === 'restricted');
  const [linkPasscodeInput, setLinkPasscodeInput] = useState<string>('');
  const [bookPasscodeInput, setBookPasscodeInput] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<string>('');
  const [maxViews, setMaxViews] = useState<string>('');
  const [linkLabel, setLinkLabel] = useState<string>('Instant Share & QR Link');
  const [allowDownload, setAllowDownload] = useState<boolean>(
    flipbook.allowDownload ?? flipbook.settings?.navigation?.allowDownload ?? true
  );
  const [allowPrint, setAllowPrint] = useState<boolean>(
    flipbook.allowPrint ?? flipbook.settings?.navigation?.allowPrint ?? true
  );
  const [allowAiAssistant, setAllowAiAssistant] = useState<boolean>(
    flipbook.allowAiAssistant ?? true
  );

  const [memberEmail, setMemberEmail] = useState<string>('');
  const [grantExpiresAt, setGrantExpiresAt] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrDownloadPngUrl, setQrDownloadPngUrl] = useState<string>('');
  const [qrSvgDataUrl, setQrSvgDataUrl] = useState<string>('');
  const [embedWidth, setEmbedWidth] = useState<string>('100%');
  const [embedHeight, setEmbedHeight] = useState<string>('600px');
  const [qrUseDirectPublic, setQrUseDirectPublic] = useState<boolean>(false);

  const activeLinks = useMemo(
    () => shareLinks.filter((l) => computeShareLinkStatus(l) === 'active'),
    [shareLinks]
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const resolvedSelectedToken =
    selectedToken && activeLinks.some((l) => l.token === selectedToken)
      ? selectedToken
      : activeLinks[0]?.token || '';
  const selectedLinkObj = activeLinks.find((l) => l.token === resolvedSelectedToken) || null;

  const shareTarget = resolveShareTargetUrl({
    origin,
    flipbook,
    activeShareToken: qrUseDirectPublic && visibility === 'public' ? '' : resolvedSelectedToken,
    visibility
  });
  const shareUrl = shareTarget.url;

  const embedTarget = resolveEmbedTargetUrl({
    origin,
    flipbook,
    activeShareToken: resolvedSelectedToken,
    visibility
  });
  const iframeSnippet = `<iframe src="${embedTarget.url}" width="${embedWidth}" height="${embedHeight}" frameborder="0" allowfullscreen allow="clipboard-write" style="border: 1px solid #DCE3EC; border-radius: 8px; box-shadow: 0 8px 24px rgba(1,69,242,0.08);"></iframe>`;

  const loadShareData = useCallback(async () => {
    if (!isOpen) return;
    setLoadingLinks(true);
    try {
      const [linksRes, grantsRes] = await Promise.all([
        rbacApi.listShareLinks(flipbook.id).catch(() => []),
        canEdit ? rbacApi.listAccessGrants(flipbook.id).catch(() => []) : Promise.resolve([])
      ]);
      setShareLinks(linksRes);
      setGrants(grantsRes);
      const firstActive = linksRes.find((l) => computeShareLinkStatus(l) === 'active');
      if (firstActive) {
        setSelectedToken(firstActive.token);
      } else {
        setSelectedToken('');
      }
    } finally {
      setLoadingLinks(false);
    }
  }, [flipbook.id, isOpen, canEdit]);

  useEffect(() => {
    if (!isOpen) return;
    const initVis: VisibilityMode =
      flipbook.visibility ||
      (flipbook.publishStatus === 'draft' || flipbook.status === 'draft'
        ? 'private'
        : flipbook.publishStatus === 'published'
          ? 'public'
          : 'unlisted');
    setVisibility(initVis);
    setAccessMode(
      flipbook.accessMode ||
        (initVis === 'restricted'
          ? 'grant_only'
          : flipbook.passwordProtected || flipbook.hasPassword || flipbook.status === 'password'
            ? 'passcode'
            : 'public_link')
    );
    setAllowedOriginsInput((flipbook.allowedEmbedOrigins || []).join(', '));
    setRequireLogin(initVis === 'restricted');
    setLinkPasscodeInput('');
    setBookPasscodeInput('');
    setAllowDownload(flipbook.allowDownload ?? flipbook.settings?.navigation?.allowDownload ?? true);
    setAllowPrint(flipbook.allowPrint ?? flipbook.settings?.navigation?.allowPrint ?? true);
    setAllowAiAssistant(flipbook.allowAiAssistant ?? true);
    setSelectedToken(flipbook.defaultShareToken || '');
    setQrUseDirectPublic(false);
    setStatusMessage(null);
    setErrorMessage(null);
  }, [flipbook, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    void loadShareData();
  }, [loadShareData]);

  useEffect(() => {
    if (!isOpen) return;
    QRCode.toDataURL(shareUrl, {
      width: 300,
      margin: 2,
      color: { dark: '#0A1128', light: '#FFFFFF' }
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});

    QRCode.toDataURL(shareUrl, {
      width: 640,
      margin: 3,
      color: { dark: '#0A1128', light: '#FFFFFF' }
    })
      .then((url) => setQrDownloadPngUrl(url))
      .catch(() => {});

    QRCode.toString(shareUrl, {
      type: 'svg',
      margin: 2,
      color: { dark: '#0A1128', light: '#FFFFFF' }
    })
      .then((svg) => setQrSvgDataUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`))
      .catch(() => {});
  }, [isOpen, shareUrl]);

  if (!isOpen) return null;

  const hasExistingPassword = Boolean(flipbook.passwordProtected || flipbook.hasPassword || flipbook.status === 'password');

  const savedVisibility: VisibilityMode =
    flipbook.visibility ||
    (flipbook.publishStatus === 'draft' || flipbook.status === 'draft'
      ? 'private'
      : flipbook.publishStatus === 'published'
        ? 'public'
        : 'unlisted');
  const savedAccessMode: AccessMode =
    flipbook.accessMode ||
    (savedVisibility === 'restricted'
      ? 'grant_only'
      : hasExistingPassword
        ? 'passcode'
        : 'public_link');
  const hasUnsavedAccessChanges =
    canEdit &&
    (visibility !== savedVisibility ||
      accessMode !== savedAccessMode ||
      Boolean(bookPasscodeInput.trim()) ||
      allowedOriginsInput.trim() !== (flipbook.allowedEmbedOrigins || []).join(', ').trim() ||
      allowDownload !== (flipbook.allowDownload ?? flipbook.settings?.navigation?.allowDownload ?? true) ||
      allowPrint !== (flipbook.allowPrint ?? flipbook.settings?.navigation?.allowPrint ?? true) ||
      allowAiAssistant !== (flipbook.allowAiAssistant ?? true));

  const copyToClipboard = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
  };

  const handleCopyQrPng = async () => {
    if (!qrDownloadPngUrl) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const res = await fetch(qrDownloadPngUrl);
        const blob = await res.blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedKey('qr-img');
        setTimeout(() => setCopiedKey((prev) => (prev === 'qr-img' ? null : prev)), 2000);
        return;
      }
    } catch {
      await copyToClipboard(shareUrl, 'qr-img');
      return;
    }
    await copyToClipboard(shareUrl, 'qr-img');
  };

  const handleSelectVisibility = (vis: VisibilityMode) => {
    const synced = syncPolicyFromVisibility(vis, accessMode, hasExistingPassword || Boolean(bookPasscodeInput.trim()));
    setVisibility(synced.visibility);
    setAccessMode(synced.accessMode);
    setRequireLogin(synced.requireLogin);
  };

  const handleSelectAccessMode = (mode: AccessMode) => {
    const synced = syncPolicyFromAccessMode(mode, visibility);
    setAccessMode(synced.accessMode);
    setVisibility(synced.visibility);
    setRequireLogin(synced.requireLogin);
  };

  const handlePrintQrCard = () => {
    const imgSrc = qrDownloadPngUrl || qrDataUrl;
    if (!imgSrc) return;
    const win = window.open('', '_blank', 'noopener,noreferrer,width=520,height=640');
    if (!win) return;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    win.document.write(
      `<!doctype html><html><head><title>${esc(flipbook.title)} QR Code</title>` +
        `<style>body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a}` +
        `.card{background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:32px;text-align:center;max-width:380px}` +
        `img{width:260px;height:260px;display:block;margin:16px auto}` +
        `.url{font-family:monospace;font-size:11px;color:#0145F2;word-break:break-all;margin-top:8px}</style></head>` +
        `<body><div class="card"><h2 style="margin:0 0 6px;font-size:18px">${esc(flipbook.title)}</h2>` +
        `<p style="margin:0;font-size:12px;color:#475569">Scan to read online</p>` +
        `<img src="${imgSrc}" alt="QR Code" /><div class="url">${esc(shareUrl)}</div></div>` +
        `<script>window.onload=function(){window.print();};</script></body></html>`
    );
    win.document.close();
  };

  const handleSaveBookSecurity = async () => {
    const trimmedPass = bookPasscodeInput.trim();
    if (trimmedPass && trimmedPass.length < 4) {
      setErrorMessage('Passcode must be at least 4 characters.');
      return;
    }
    if (accessMode === 'passcode' && !trimmedPass && !hasExistingPassword) {
      setErrorMessage('Enter a passcode (min 4 characters) to enable Passcode Protected mode.');
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const parsedOrigins = allowedOriginsInput
        .split(/[\s,]+/)
        .map((orig) => orig.trim())
        .filter(Boolean);
      const effectiveAccessMode: AccessMode = trimmedPass && accessMode === 'public_link' ? 'passcode' : accessMode;
      const nextStatus: Flipbook['status'] =
        trimmedPass || hasExistingPassword
          ? 'password'
          : visibility === 'private'
            ? 'draft'
            : 'published';
      const updated = await api.updateFlipbook(flipbook.id, {
        visibility,
        accessMode: effectiveAccessMode,
        allowedEmbedOrigins: parsedOrigins,
        status: nextStatus,
        ...(trimmedPass ? { password: trimmedPass } : {}),
        allowDownload,
        allowPrint,
        allowAiAssistant,
        settings: {
          ...flipbook.settings,
          navigation: {
            ...flipbook.settings.navigation,
            allowDownload,
            allowPrint
          }
        }
      });
      setBookPasscodeInput('');
      setAccessMode(effectiveAccessMode);
      onFlipbookUpdated?.(updated);
      setStatusMessage('Access policies & reader controls saved.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save security settings');
    } finally {
      setSaving(false);
    }
  };

  const handleRemovePasscode = async () => {
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await api.patchPasswordConfig(flipbook.id, false);
      setBookPasscodeInput('');
      if (accessMode === 'passcode') {
        setAccessMode('public_link');
      }
      onFlipbookUpdated?.(res.flipbook);
      setStatusMessage('Password protection removed.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to remove password protection');
    } finally {
      setSaving(false);
    }
  };

  const createShareLinkAction = async (customLabel?: string) => {
    const trimmedLinkPass = linkPasscodeInput.trim();
    if (trimmedLinkPass && trimmedLinkPass.length < 4) {
      setErrorMessage('Share link passcode must be at least 4 characters.');
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const created = await rbacApi.createShareLink(flipbook.id, {
        label: (customLabel ?? linkLabel).trim() || 'Shared Link',
        requireLogin: visibility === 'restricted' ? true : requireLogin,
        passcode: trimmedLinkPass || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        maxViews: maxViews ? Number(maxViews) : null,
        allowDownload,
        allowPrint,
        allowAiAssistant
      });
      const nextLinks = [created, ...shareLinks];
      setShareLinks(nextLinks);
      setSelectedToken(created.token);
      setQrUseDirectPublic(false);
      setLinkPasscodeInput('');
      const activeCount = nextLinks.filter((l) => computeShareLinkStatus(l) === 'active').length;
      onFlipbookUpdated?.({
        ...flipbook,
        defaultShareToken: created.token,
        activeShareLinksCount: activeCount
      });
      await refreshAccess();
      setStatusMessage('Created new trackable share link & QR token.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create share link');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateShareLink = (e: React.FormEvent) => {
    e.preventDefault();
    void createShareLinkAction();
  };

  const handleRevokeLink = async (linkId: string) => {
    setErrorMessage(null);
    try {
      await rbacApi.revokeShareLink(linkId);
      const nowIso = new Date().toISOString();
      const nextLinks = shareLinks.map((l) =>
        l.id === linkId ? { ...l, revokedAt: nowIso, status: 'revoked' as const } : l
      );
      setShareLinks(nextLinks);
      const remainingActive = nextLinks.filter((l) => computeShareLinkStatus(l) === 'active');
      const nextDefaultToken = remainingActive[0]?.token;
      if (selectedToken && !remainingActive.some((l) => l.token === selectedToken)) {
        setSelectedToken(nextDefaultToken || '');
      }
      onFlipbookUpdated?.({
        ...flipbook,
        defaultShareToken: nextDefaultToken,
        activeShareLinksCount: remainingActive.length
      });
      setStatusMessage('Share link revoked immediately.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to revoke share link');
    }
  };

  const handleAddMemberGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = memberEmail.trim().toLowerCase();
    if (!email) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const grant = await rbacApi.addAccessGrant(flipbook.id, {
        granteeEmail: email,
        expiresAt: grantExpiresAt ? new Date(grantExpiresAt).toISOString() : null
      });
      setGrants((prev) => [grant, ...prev.filter((g) => g.id !== grant.id)]);
      setMemberEmail('');
      setGrantExpiresAt('');
      setStatusMessage(`Granted access to ${grant.granteeEmail}`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add member access');
    }
  };

  const handleRemoveGrant = async (grantId: string) => {
    setErrorMessage(null);
    try {
      await rbacApi.removeAccessGrant(flipbook.id, grantId);
      setGrants((prev) => prev.filter((g) => g.id !== grantId));
      setStatusMessage('Removed member access grant.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to remove access grant');
    }
  };

  const shareOnSocial = (platform: 'twitter' | 'linkedin' | 'facebook' | 'whatsapp' | 'email') => {
    const title = encodeURIComponent(flipbook.title);
    const url = encodeURIComponent(shareUrl);
    const map: Record<typeof platform, string> = {
      twitter: `https://twitter.com/intent/tweet?text=${title}&url=${url}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
      whatsapp: `https://api.whatsapp.com/send?text=${title}%20${url}`,
      email: `mailto:?subject=${title}&body=Read%20this%20interactive%20flipbook:%20${url}`
    };
    window.open(map[platform], '_blank', 'noopener,noreferrer');
  };

  const qrTargetOptions = [
    ...activeLinks.map((l) => ({
      value: l.token,
      label: `${l.label || 'Shared Link'} (/s/${l.token.slice(0, 8)}...)`
    })),
    ...(visibility === 'public'
      ? [{ value: '__public__', label: `Public Direct URL (/view/${flipbook.slug || flipbook.id.slice(0, 8)})` }]
      : [])
  ];

  const qrSelectionValue =
    qrUseDirectPublic && visibility === 'public'
      ? '__public__'
      : resolvedSelectedToken || (visibility === 'public' ? '__public__' : '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/25 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share, QR & Access Controls"
        className="bg-[#FFFFFF] rounded-lg max-w-2xl w-full shadow-card overflow-hidden border border-[#DCE3EC] flex flex-col max-h-[90vh]"
      >
        <div className="px-6 py-5 border-b border-[#DCE3EC] flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#0A1128]">Share, QR &amp; Access Controls</h3>
            <p className="text-xs text-[#5A657D]">
              Distribute trackable links and mobile QR codes, or gate access via passcode, lead form, org SSO, and member grants
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Share & Access Controls"
            className="text-[#5A657D] hover:text-[#0A1128] p-1.5 rounded-lg hover:bg-[#E0E8FF] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex overflow-x-auto border-b border-[#DCE3EC] px-6 gap-5 bg-[#EDF1F5]">
          {([
            { id: 'link', label: 'Share Link', icon: Globe },
            { id: 'qr', label: 'QR Code', icon: QrCode },
            { id: 'access', label: 'Access & Members', icon: Shield },
            { id: 'embed', label: 'Embed', icon: Code2 },
            { id: 'social', label: 'Social', icon: Share2 }
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`py-3.5 text-xs font-bold whitespace-nowrap flex items-center gap-1.5 border-b-2 transition ${
                activeTab === id
                  ? 'border-[#0145F2] text-[#0145F2]'
                  : 'border-transparent text-[#5A657D] hover:text-[#0A1128]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {!canShare && (
            <div className="px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/25 text-xs font-semibold text-[#DC2626] flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                {plan === 'free'
                  ? 'Link and QR sharing is disabled on the Free plan (0 shares). Upgrade to Standard or Enterprise to generate share links.'
                  : 'Your current role does not permit creating or distributing share links.'}
              </span>
            </div>
          )}
          {canShare && quotas?.dailyShareLimit !== null && quotas?.dailyShareLimit !== undefined && (
            <div className="px-4 py-2.5 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/20 text-xs font-semibold text-[#0145F2] flex items-center justify-between gap-2">
              <span>
                Daily Share Usage (UTC): {quotas.sharesUsedToday} / {quotas.dailyShareLimit} used today ({quotas.sharesRemainingToday ?? 0} remaining)
              </span>
              <span className="font-bold">{activeLinks.length} active links</span>
            </div>
          )}
          {statusMessage && (
            <div className="px-4 py-2.5 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/20 text-xs font-semibold text-[#0145F2]">
              {statusMessage}
            </div>
          )}
          {errorMessage && (
            <div className="px-4 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
              {errorMessage}
            </div>
          )}

          {activeTab === 'link' && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-2">
                  {shareTarget.usesShareToken
                    ? 'Active Trackable Share & QR URL'
                    : visibility === 'public'
                      ? 'Public Direct Reader URL'
                      : 'Direct URL (Generate a Share Token Below for External Readers)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 px-4 py-3 bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg text-sm font-medium text-[#0A1128] select-all focus:outline-none focus:border-[#0145F2]"
                  />
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(shareUrl, 'main-link')}
                    className="flex items-center gap-1.5 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-semibold text-xs px-5 py-3 rounded-lg transition shadow-card"
                  >
                    {copiedKey === 'main-link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedKey === 'main-link' ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                {shareTarget.needsShareToken && (
                  <div className="mt-2.5 p-3 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30 text-xs text-[#92400E] flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0 text-[#D97706]" />
                      <span>
                        No active <code className="font-mono">/s/</code> share token yet. External readers cannot open unlisted books via <code className="font-mono">/view/</code>.
                      </span>
                    </span>
                    {canShare && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void createShareLinkAction('Quick Share Link')}
                        className="shrink-0 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-[11px] transition disabled:opacity-50"
                      >
                        Generate Token Now
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="p-4 bg-[#E0E8FF] border border-[#0145F2]/20 rounded-lg flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#0A1128]">
                    Mode: {visibility.toUpperCase()} • {accessMode.replace(/_/g, ' ').toUpperCase()}
                    {selectedLinkObj?.requireLogin || visibility === 'restricted' ? ' • SIGN IN REQUIRED' : ''}
                  </div>
                  <div className="text-xs text-[#5A657D]">
                    {visibility === 'restricted' || selectedLinkObj?.requireLogin
                      ? 'Readers sign in first and return automatically to this publication.'
                      : hasExistingPassword || selectedLinkObj?.hasPasscode
                        ? 'Readers unlock directly via passcode with zero account signup.'
                        : 'Readers open immediately with zero signup.'}
                  </div>
                </div>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 flex items-center gap-1 text-xs font-bold text-[#0145F2] hover:text-[#0035C0] bg-[#FFFFFF] px-3 py-1.5 rounded-lg border border-[#DCE3EC] transition"
                >
                  <span>Open Reader</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <form onSubmit={handleCreateShareLink} className="p-4 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[#0A1128] uppercase tracking-wider flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#0145F2]" />
                    Generate New Trackable Share Token
                  </h4>
                  <button
                    type="submit"
                    disabled={saving || !canShare}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Link &amp; QR
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    placeholder="Label (e.g. Fall 2026 Section)"
                    className="px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128]"
                  />
                  <input
                    type="password"
                    value={linkPasscodeInput}
                    onChange={(e) => setLinkPasscodeInput(e.target.value)}
                    placeholder="Optional link passcode (min 4 chars)"
                    className="px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128]"
                  />
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    title="Optional link expiry"
                    className="px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={maxViews}
                    onChange={(e) => setMaxViews(e.target.value)}
                    placeholder="Max views (optional)"
                    className="px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128]"
                  />
                </div>
                <div className="flex items-center gap-2 text-xs text-[#0A1128] font-medium pt-1">
                  <Toggle
                    size="sm"
                    ariaLabel="Require Sign-In before reading"
                    checked={visibility === 'restricted' ? true : requireLogin}
                    disabled={visibility === 'restricted'}
                    onChange={setRequireLogin}
                  />
                  <span>
                    Require Sign-In before reading{' '}
                    <span className="text-[#5A657D]">(leave off for Instant No-Auth Link / QR)</span>
                  </span>
                </div>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                  Issued Share Links ({shareLinks.length})
                </div>
                {loadingLinks ? (
                  <div className="text-xs text-[#5A657D]">Loading share links...</div>
                ) : shareLinks.length === 0 ? (
                  <div className="text-xs text-[#5A657D]">Create a share token above to distribute a trackable <code className="font-mono">/s/</code> URL and QR code.</div>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto">
                    {shareLinks.map((link) => {
                      const status = computeShareLinkStatus(link);
                      const fullLinkUrl = `${origin}/s/${encodeURIComponent(link.token)}`;
                      const isSelectedQr = resolvedSelectedToken === link.token && !qrUseDirectPublic;
                      return (
                        <div
                          key={link.id}
                          className="flex items-center justify-between gap-2.5 p-3 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedToken(link.token);
                              setQrUseDirectPublic(false);
                            }}
                            className="text-left min-w-0 flex-1"
                          >
                            <div className="font-bold text-[#0A1128] truncate flex items-center gap-1.5 flex-wrap">
                              <span>{link.label || 'Shared Link'}</span>
                              {status === 'active' ? (
                                <span className="px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#059669] text-[10px] font-bold">
                                  Active
                                </span>
                              ) : status === 'revoked' ? (
                                <span className="px-1.5 py-0.5 rounded bg-[#EDF1F5] text-[#5A657D] text-[10px] font-bold">
                                  Revoked
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-[#FEF2F2] text-[#DC2626] text-[10px] font-bold">
                                  {status === 'limit_reached' ? 'View Limit' : 'Expired'}
                                </span>
                              )}
                              {isSelectedQr && status === 'active' && (
                                <span className="px-1.5 py-0.5 rounded bg-[#E0E8FF] text-[#0145F2] text-[10px]">
                                  Selected in QR
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-[#5A657D] truncate mt-0.5">
                              /s/{link.token} • {link.viewCount}
                              {link.maxViews ? `/${link.maxViews}` : ''} views
                              {link.hasPasscode ? ' • Passcode' : ''}
                              {link.requireLogin ? ' • Login' : ''}
                              {link.expiresAt ? ` • Exp ${new Date(link.expiresAt).toLocaleDateString()}` : ''}
                            </div>
                          </button>

                          {status === 'active' && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void copyToClipboard(fullLinkUrl, `link-${link.id}`)}
                                title="Copy share URL"
                                className="px-2 py-1 rounded-lg border border-[#DCE3EC] text-[#0A1128] hover:bg-[#E0E8FF] font-semibold transition"
                              >
                                {copiedKey === `link-${link.id}` ? <Check className="w-3.5 h-3.5 text-[#0145F2]" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedToken(link.token);
                                  setQrUseDirectPublic(false);
                                  setActiveTab('qr');
                                }}
                                title="Show QR Code for this link"
                                className="px-2 py-1 rounded-lg border border-[#DCE3EC] text-[#0A1128] hover:bg-[#E0E8FF] font-semibold transition"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRevokeLink(link.id)}
                                className="px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50 transition"
                              >
                                Revoke
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'qr' && (
            <div className="flex flex-col items-center justify-center text-center space-y-4 py-2">
              {qrTargetOptions.length > 0 && (
                <div className="w-full max-w-sm text-left">
                  <label className="block text-[11px] font-bold text-[#0A1128] uppercase tracking-wider mb-1">
                    QR Target Link
                  </label>
                  <SelectDropdown<string>
                    id="qr-target-select"
                    ariaLabel="QR Target Link"
                    size="sm"
                    fullWidth
                    value={qrSelectionValue}
                    onChange={(val) => {
                      if (val === '__public__') {
                        setQrUseDirectPublic(true);
                      } else {
                        setQrUseDirectPublic(false);
                        setSelectedToken(val);
                      }
                    }}
                    options={qrTargetOptions}
                  />
                </div>
              )}

              {shareTarget.needsShareToken && (
                <div className="w-full max-w-md p-3.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30 text-xs text-[#92400E] flex items-center justify-between gap-3 text-left">
                  <span>
                    Generate a trackable <code className="font-mono">/s/</code> token so mobile scanners can open this unlisted book without 403 errors.
                  </span>
                  {canShare && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void createShareLinkAction('QR Mobile Link')}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-[11px] transition disabled:opacity-50"
                    >
                      Generate QR Token
                    </button>
                  )}
                </div>
              )}

              <div className="p-4 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg shadow-card">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR Code" className="w-52 h-52 object-contain" />
                ) : (
                  <div className="w-52 h-52 bg-[#EDF1F5] animate-pulse rounded-lg" />
                )}
              </div>
              <div>
                <h4 className="font-bold text-sm text-[#0A1128]">Scan to Open Directly on Mobile</h4>
                <p className="text-xs text-[#5A657D] mt-0.5">
                  {selectedLinkObj?.requireLogin || visibility === 'restricted'
                    ? 'Mobile scanners will sign in first, then return straight to this book'
                    : hasExistingPassword || selectedLinkObj?.hasPasscode
                      ? 'Mobile scanners enter the passcode directly — no account required'
                      : 'Readers scanning this QR code open immediately without creating an account'}
                </p>
                <p className="text-[11px] font-mono text-[#0145F2] mt-1 break-all max-w-md">{shareUrl}</p>
              </div>
              {qrDataUrl && (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(shareUrl, 'qr-url')}
                    className="flex items-center gap-1.5 bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] font-semibold text-xs px-4 py-2.5 rounded-lg transition"
                  >
                    {copiedKey === 'qr-url' ? <Check className="w-4 h-4 text-[#0145F2]" /> : <Copy className="w-4 h-4 text-[#0145F2]" />}
                    <span>{copiedKey === 'qr-url' ? 'URL Copied' : 'Copy URL'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyQrPng()}
                    className="flex items-center gap-1.5 bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] font-semibold text-xs px-4 py-2.5 rounded-lg transition"
                  >
                    {copiedKey === 'qr-img' ? <Check className="w-4 h-4 text-[#0145F2]" /> : <QrCode className="w-4 h-4 text-[#0145F2]" />}
                    <span>{copiedKey === 'qr-img' ? 'Copied!' : 'Copy QR'}</span>
                  </button>
                  <a
                    href={qrDownloadPngUrl || qrDataUrl}
                    download={`${flipbook.slug || flipbook.id}-qr.png`}
                    className="flex items-center gap-2 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-semibold text-xs px-4 py-2.5 rounded-lg transition shadow-card"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download PNG</span>
                  </a>
                  {qrSvgDataUrl && (
                    <a
                      href={qrSvgDataUrl}
                      download={`${flipbook.slug || flipbook.id}-qr.svg`}
                      className="flex items-center gap-2 bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] font-semibold text-xs px-4 py-2.5 rounded-lg transition"
                    >
                      <Download className="w-4 h-4 text-[#0145F2]" />
                      <span>Download SVG</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handlePrintQrCard}
                    className="flex items-center gap-1.5 bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] font-semibold text-xs px-4 py-2.5 rounded-lg transition"
                  >
                    <Printer className="w-4 h-4 text-[#0145F2]" />
                    <span>Print QR</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'access' && (
            <div className="space-y-5">
              {!canEdit && (
                <div className="px-4 py-2.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30 text-xs font-medium text-[#92400E]">
                  Editor role or higher is required to modify book-wide access policies or member grants. You can still issue and revoke Share Links and QR codes.
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                  Who Can Access This Publication?
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    { vis: 'unlisted', title: 'Anyone with Link / QR', desc: 'Hidden from feeds; open via /s/ link' },
                    { vis: 'public', title: 'Public Showcase', desc: 'Listed + open /view/ read' },
                    { vis: 'restricted', title: 'Invited Members Only', desc: 'Requires sign in + grant or org' },
                    { vis: 'private', title: 'Private Draft', desc: 'Owner / workspace editors only' }
                  ] as const).map((opt) => {
                    const selected = visibility === opt.vis;
                    return (
                      <button
                        key={opt.vis}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleSelectVisibility(opt.vis)}
                        className={`p-3 rounded-lg border text-left transition disabled:opacity-60 ${
                          selected
                            ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0A1128]'
                            : 'bg-[#FFFFFF] border-[#DCE3EC] text-[#5A657D] hover:border-[#0145F2]/40'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#0A1128]">{opt.title}</div>
                        <div className="text-[11px] text-[#5A657D]">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-[#0A1128] uppercase tracking-wider flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#0145F2]" />
                      Book Passcode (No Login)
                    </label>
                    {hasExistingPassword && canEdit && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleRemovePasscode()}
                        className="text-[11px] font-bold text-[#DC2626] hover:underline disabled:opacity-50"
                      >
                        Remove Passcode
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    disabled={!canEdit}
                    value={bookPasscodeInput}
                    onChange={(e) => setBookPasscodeInput(e.target.value)}
                    placeholder={hasExistingPassword ? 'Protected — type new to replace...' : 'Set or replace passcode...'}
                    className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2] disabled:bg-[#EDF1F5]"
                  />
                </div>

                <div className="space-y-2.5 pt-1">
                  {[
                    { label: 'Allow PDF Download', checked: allowDownload, set: setAllowDownload },
                    { label: 'Allow Printing', checked: allowPrint, set: setAllowPrint },
                    { label: 'Allow AI Assistant', checked: allowAiAssistant, set: setAllowAiAssistant }
                  ].map((toggle) => (
                    <div key={toggle.label} className="flex items-center justify-between text-xs font-semibold text-[#0A1128]">
                      <span>{toggle.label}</span>
                      <Toggle
                        size="sm"
                        disabled={!canEdit}
                        ariaLabel={toggle.label}
                        checked={toggle.checked}
                        onChange={toggle.set}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="publish-access-mode" className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5">
                    Access Policy Mode
                  </label>
                  <SelectDropdown<AccessMode>
                    id="publish-access-mode"
                    ariaLabel="Access Policy Mode"
                    size="md"
                    fullWidth
                    disabled={!canEdit}
                    minMenuWidth={240}
                    value={accessMode}
                    onChange={handleSelectAccessMode}
                    options={[
                      { value: 'public_link', label: 'Public / Instant Link' },
                      { value: 'passcode', label: 'Passcode Protected' },
                      { value: 'lead_gate', label: 'Lead-Capture Gate' },
                      { value: 'org_sso', label: 'Organization SSO' },
                      { value: 'grant_only', label: 'Authorized Member Grants Only' }
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="publish-allowed-origins" className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5">
                    Domain-Locked Embeds (CSP Origins)
                  </label>
                  <input
                    id="publish-allowed-origins"
                    type="text"
                    disabled={!canEdit}
                    value={allowedOriginsInput}
                    onChange={(e) => setAllowedOriginsInput(e.target.value)}
                    placeholder="https://docs.company.com, https://portal.client.com"
                    className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] placeholder:text-[#5A657D] focus:outline-none focus:border-[#0145F2] disabled:bg-[#EDF1F5]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  {accessMode === 'org_sso' && !flipbook.orgId && (
                    <p className="text-[11px] font-semibold text-[#D97706]">
                      Personal book: create or switch into an Organization workspace to allow org-member SSO reads.
                    </p>
                  )}
                  {hasUnsavedAccessChanges && !(accessMode === 'org_sso' && !flipbook.orgId) && (
                    <p className="text-[11px] font-semibold text-[#0145F2]">
                      Unsaved access policy changes
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={saving || !canEdit}
                  onClick={() => void handleSaveBookSecurity()}
                  className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition shadow-card disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Access Controls'}
                </button>
              </div>

              <div className="pt-4 border-t border-[#DCE3EC] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                    <Users className="w-3.5 h-3.5 text-[#0145F2]" />
                    Authorized Member Access Grants ({grants.length})
                  </div>
                  {grants.length > 0 && visibility !== 'restricted' && accessMode !== 'grant_only' && (
                    <span className="text-[11px] font-semibold text-[#D97706]">
                      Select &quot;Invited Members Only&quot; above to enforce grants
                    </span>
                  )}
                </div>
                <form onSubmit={handleAddMemberGrant} className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2">
                  <input
                    type="email"
                    disabled={!canEdit}
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="member@company.com"
                    className="px-3.5 py-2.5 bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2] disabled:opacity-60"
                  />
                  <input
                    type="datetime-local"
                    disabled={!canEdit}
                    value={grantExpiresAt}
                    onChange={(e) => setGrantExpiresAt(e.target.value)}
                    title="Optional grant expiry"
                    className="px-3 py-2.5 bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2] disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={!canEdit || !memberEmail.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Grant
                  </button>
                </form>

                {grants.length === 0 ? (
                  <p className="text-xs text-[#5A657D]">
                    No individual member grants added yet. Add verified email addresses to allow private sign-in access.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {grants.map((g) => (
                      <div key={g.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#EDF1F5] text-xs">
                        <div className="min-w-0">
                          <span className="font-medium text-[#0A1128] truncate block">
                            {g.granteeEmail || g.granteeUserId || g.granteeGroupId}
                          </span>
                          {g.expiresAt && (
                            <span className="text-[10px] text-[#5A657D]">
                              Expires {new Date(g.expiresAt).toLocaleString()}
                            </span>
                          )}
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveGrant(g.id)}
                            className="text-red-700 hover:text-red-800 p-1 shrink-0"
                            aria-label="Remove grant"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'embed' && (
            <div className="space-y-4">
              {!embedTarget.embeddable && embedTarget.reason && (
                <div className="p-3.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30 text-xs text-[#92400E] flex items-center justify-between gap-3">
                  <span>{embedTarget.reason}</span>
                  {visibility !== 'private' && canShare && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void createShareLinkAction('Website Embed Link')}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-[11px] transition disabled:opacity-50"
                    >
                      Create Embed Token
                    </button>
                  )}
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-[#EDF1F5] border border-[#DCE3EC] flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-[#0A1128]">
                    {allowedOriginsInput.trim()
                      ? `Domain Lock Active (${allowedOriginsInput.split(/[\s,]+/).filter(Boolean).length} origins in CSP)`
                      : 'Open Embed Policy (Any website via iframe)'}
                  </div>
                  <div className="text-[#5A657D]">
                    {allowedOriginsInput.trim()
                      ? `CSP frame-ancestors enforced on /embed/ for: ${allowedOriginsInput}`
                      : 'Optional: restrict iframe origins under Access & Members -> Domain-Locked Embeds.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('access')}
                  className="shrink-0 text-xs font-bold text-[#0145F2] hover:underline"
                >
                  Configure
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5">Width</label>
                  <input
                    type="text"
                    value={embedWidth}
                    onChange={(e) => setEmbedWidth(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-sm text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5">Height</label>
                  <input
                    type="text"
                    value={embedHeight}
                    onChange={(e) => setEmbedHeight(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-sm text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>
              </div>
              <textarea
                readOnly
                rows={3}
                value={iframeSnippet}
                className="w-full px-4 py-3 bg-[#EDF1F5] border border-[#DCE3EC] text-[#0A1128] font-mono text-xs rounded-lg select-all focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void copyToClipboard(iframeSnippet, 'embed-code')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition"
                >
                  {copiedKey === 'embed-code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'embed-code' ? 'Copied Snippet' : 'Copy Embed Code'}
                </button>
                <a
                  href={embedTarget.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FFFFFF] hover:bg-[#E0E8FF] border border-[#DCE3EC] text-[#0A1128] text-xs font-bold transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#0145F2]" />
                  Test Embed View
                </a>
              </div>
            </div>
          )}

          {activeTab === 'social' && (
            <div className="space-y-4">
              {shareTarget.needsShareToken && (
                <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/30 text-xs text-[#92400E] flex items-center justify-between gap-3">
                  <span>Generate a share token first so social links work for external readers without login.</span>
                  {canShare && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void createShareLinkAction('Social Share Link')}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white font-bold text-[11px] transition"
                    >
                      Generate Link
                    </button>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {([
                  { id: 'twitter', label: 'X / Twitter' },
                  { id: 'linkedin', label: 'LinkedIn' },
                  { id: 'facebook', label: 'Facebook' },
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'email', label: 'Email' }
                ] as const).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => shareOnSocial(item.id)}
                    className="py-3 px-4 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#E0E8FF] text-xs font-bold text-[#0A1128] transition"
                  >
                    Share on {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
