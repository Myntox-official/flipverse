import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Plus,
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
  const { canShare, quotas, plan, refreshAccess } = useAccessControl();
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
  const [passcodeInput, setPasscodeInput] = useState<string>('');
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
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [copiedEmbed, setCopiedEmbed] = useState<boolean>(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrSvgDataUrl, setQrSvgDataUrl] = useState<string>('');
  const [embedWidth, setEmbedWidth] = useState<string>('100%');
  const [embedHeight, setEmbedHeight] = useState<string>('600px');

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  const activeShareToken = selectedToken || shareLinks.find((l) => !l.revokedAt)?.token || '';
  const shareUrl = activeShareToken
    ? `${origin}/s/${activeShareToken}`
    : `${origin}/view/${flipbook.id}`;
  const embedUrl = `${origin}/embed/${flipbook.id}`;
  const iframeSnippet = `<iframe src="${embedUrl}" width="${embedWidth}" height="${embedHeight}" frameborder="0" allowfullscreen allow="clipboard-write" style="border: 1px solid #DCE3EC; border-radius: 8px; box-shadow: 0 8px 24px rgba(1,69,242,0.08);"></iframe>`;

  const loadShareData = useCallback(async () => {
    if (!isOpen) return;
    setLoadingLinks(true);
    try {
      const [linksRes, grantsRes] = await Promise.all([
        rbacApi.listShareLinks(flipbook.id).catch(() => []),
        rbacApi.listAccessGrants(flipbook.id).catch(() => [])
      ]);
      setShareLinks(linksRes);
      setGrants(grantsRes);
      const firstActive = linksRes.find((l) => !l.revokedAt);
      if (firstActive) {
        setSelectedToken(firstActive.token);
      }
    } finally {
      setLoadingLinks(false);
    }
  }, [flipbook.id, isOpen]);

  useEffect(() => {
    void loadShareData();
  }, [loadShareData]);

  useEffect(() => {
    if (!isOpen) return;
    QRCode.toDataURL(shareUrl, {
      width: 300,
      margin: 2,
      color: {
        dark: '#0A1128',
        light: '#FFFFFF'
      }
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});

    QRCode.toString(shareUrl, {
      type: 'svg',
      margin: 2,
      color: {
        dark: '#0A1128',
        light: '#FFFFFF'
      }
    })
      .then((svg) => setQrSvgDataUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`))
      .catch(() => {});
  }, [isOpen, shareUrl]);

  if (!isOpen) return null;

  const copyToClipboard = (text: string, type: 'link' | 'embed') => {
    navigator.clipboard.writeText(text);
    if (type === 'link') {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedEmbed(true);
      setTimeout(() => setCopiedEmbed(false), 2000);
    }
  };

  const handleSaveBookSecurity = async () => {
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const parsedOrigins = allowedOriginsInput
        .split(/[\s,]+/)
        .map((origin) => origin.trim())
        .filter(Boolean);
      const updated = await api.updateFlipbook(flipbook.id, {
        visibility,
        accessMode,
        allowedEmbedOrigins: parsedOrigins,
        status: visibility === 'private' ? 'draft' : passcodeInput.trim() ? 'password' : 'published',
        password: passcodeInput.trim() || undefined,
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
      onFlipbookUpdated?.(updated);
      setStatusMessage('Publication privacy & reader controls saved.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save security settings');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const created = await rbacApi.createShareLink(flipbook.id, {
        label: linkLabel.trim() || 'Shared Link',
        requireLogin: visibility === 'restricted' ? true : requireLogin,
        passcode: passcodeInput.trim() || undefined,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        maxViews: maxViews ? Number(maxViews) : null,
        allowDownload,
        allowPrint,
        allowAiAssistant
      });
      setShareLinks((prev) => [created, ...prev]);
      setSelectedToken(created.token);
      await refreshAccess();
      setStatusMessage('Created new trackable share link & QR token.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create share link');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeLink = async (linkId: string) => {
    setErrorMessage(null);
    try {
      await rbacApi.revokeShareLink(linkId);
      setShareLinks((prev) =>
        prev.map((l) => (l.id === linkId ? { ...l, revokedAt: new Date().toISOString() } : l))
      );
      setStatusMessage('Share link revoked immediately.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to revoke share link');
    }
  };

  const handleAddMemberGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberEmail.trim()) return;
    setErrorMessage(null);
    try {
      const grant = await rbacApi.addAccessGrant(flipbook.id, {
        granteeEmail: memberEmail.trim()
      });
      setGrants((prev) => [grant, ...prev]);
      setMemberEmail('');
      setStatusMessage(`Granted access to ${grant.granteeEmail}`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to add member access');
    }
  };

  const handleRemoveGrant = async (grantId: string) => {
    try {
      await rbacApi.removeAccessGrant(flipbook.id, grantId);
      setGrants((prev) => prev.filter((g) => g.id !== grantId));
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1128]/20 backdrop-blur-sm p-4 animate-in fade-in duration-150">
      <div className="bg-[#FFFFFF] rounded-lg max-w-2xl w-full shadow-card overflow-hidden border border-[#DCE3EC] flex flex-col max-h-[90vh]">

        <div className="px-6 py-5 border-b border-[#DCE3EC] flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-[#0A1128]">Share, QR &amp; Access Controls</h3>
            <p className="text-xs text-[#5A657D]">
              Let readers open via direct link/QR without signup, or restrict access via passcode, lead gate, SSO, or member grants
            </p>
          </div>
          <button
            onClick={onClose}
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
            <div className="px-4 py-2.5 rounded-lg bg-[#E0E8FF] border border-[#0145F2]/20 text-xs font-semibold text-[#0145F2]">
              Daily Share Usage (UTC): {quotas.sharesUsedToday} / {quotas.dailyShareLimit} used today ({quotas.sharesRemainingToday ?? 0} remaining).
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
                  Direct Reader URL (No Login Required When Public/Unlisted)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="flex-1 px-4 py-3 bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg text-sm font-medium text-[#0A1128] select-all focus:outline-none focus:border-[#0145F2]"
                  />
                  <button
                    onClick={() => copyToClipboard(shareUrl, 'link')}
                    className="flex items-center gap-1.5 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-semibold text-xs px-5 py-3 rounded-lg transition shadow-card"
                  >
                    {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedLink ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <div className="p-4 bg-[#E0E8FF] border border-[#0145F2]/20 rounded-lg flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#0A1128]">
                    Mode: {visibility.toUpperCase()} {requireLogin ? '• LOGIN REQUIRED' : '• OPEN VIA LINK / QR'}
                  </div>
                  <div className="text-xs text-[#5A657D]">
                    {visibility === 'restricted' || requireLogin
                      ? 'Readers sign in first (returning automatically to this book).'
                      : 'Viewers can read or enter a passcode directly with zero signup.'}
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
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={linkLabel}
                    onChange={(e) => setLinkLabel(e.target.value)}
                    placeholder="Label (e.g. Fall 2026 Section)"
                    className="px-3 py-2 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128]"
                  />
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    title="Optional expiry"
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
                <label className="inline-flex items-center gap-2 text-xs text-[#0A1128] font-medium cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={visibility === 'restricted' ? true : requireLogin}
                    disabled={visibility === 'restricted'}
                    onChange={(e) => setRequireLogin(e.target.checked)}
                    className="rounded-lg accent-[#0145F2]"
                  />
                  <span>
                    Require Sign-In before reading{' '}
                    <span className="text-[#5A657D]">(leave unchecked for Instant No-Auth Link / QR)</span>
                  </span>
                </label>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                  Issued Share Links ({shareLinks.length})
                </div>
                {loadingLinks ? (
                  <div className="text-xs text-[#5A657D]">Loading share links...</div>
                ) : shareLinks.length === 0 ? (
                  <div className="text-xs text-[#5A657D]">Create a share token above to distribute a trackable `/s/` URL and QR code.</div>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {shareLinks.map((link) => (
                      <div
                        key={link.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedToken(link.token)}
                          className="text-left min-w-0 flex-1"
                        >
                          <div className="font-bold text-[#0A1128] truncate">
                            {link.label || 'Shared Link'}
                            {selectedToken === link.token && (
                              <span className="ml-2 px-1.5 py-0.5 rounded-lg bg-[#E0E8FF] text-[#0145F2] text-[10px]">
                                Active in QR
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-[#5A657D] truncate">
                            /s/{link.token} • {link.viewCount} views
                            {link.hasPasscode ? ' • Passcode' : ''}
                            {link.requireLogin ? ' • Login' : ''}
                          </div>
                        </button>
                        {link.revokedAt ? (
                          <span className="text-[11px] font-bold text-[#5A657D] px-2 py-1 rounded-lg bg-[#EDF1F5]">
                            Revoked
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRevokeLink(link.id)}
                            className="shrink-0 px-2.5 py-1 rounded-lg border border-red-200 text-red-700 font-semibold hover:bg-red-50 transition"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'qr' && (
            <div className="flex flex-col items-center justify-center text-center space-y-4 py-2">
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
                  Readers scanning this QR code open immediately without creating an account
                </p>
                <p className="text-[11px] font-mono text-[#0145F2] mt-1">{shareUrl}</p>
              </div>
              {qrDataUrl && (
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href={qrDataUrl}
                    download={`${flipbook.slug}-qr.png`}
                    className="flex items-center gap-2 bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] font-semibold text-xs px-4 py-2.5 rounded-lg transition shadow-card"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download PNG</span>
                  </a>
                  {qrSvgDataUrl && (
                    <a
                      href={qrSvgDataUrl}
                      download={`${flipbook.slug}-qr.svg`}
                      className="flex items-center gap-2 bg-[#FFFFFF] hover:bg-[#E0E8FF] text-[#0A1128] border border-[#DCE3EC] font-semibold text-xs px-4 py-2.5 rounded-lg transition"
                    >
                      <Download className="w-4 h-4 text-[#0145F2]" />
                      <span>Download SVG</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'access' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                  Who Can Access This Publication?
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    { vis: 'unlisted', reqLogin: false, title: 'Anyone with Link / QR', desc: 'Zero login required' },
                    { vis: 'public', reqLogin: false, title: 'Public Showcase', desc: 'Listed + open read' },
                    { vis: 'restricted', reqLogin: true, title: 'Invited Members Only', desc: 'Requires sign in + grant' },
                    { vis: 'private', reqLogin: true, title: 'Private Draft', desc: 'Owner only' }
                  ] as const).map((opt) => {
                    const selected = visibility === opt.vis;
                    return (
                      <button
                        key={opt.vis}
                        type="button"
                        onClick={() => {
                          setVisibility(opt.vis);
                          setRequireLogin(opt.reqLogin);
                        }}
                        className={`p-3 rounded-lg border text-left transition ${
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
                  <label className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#0145F2]" />
                    Optional Passcode (No Login)
                  </label>
                  <input
                    type="password"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="Set or replace passcode..."
                    className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>

                <div className="space-y-2 pt-1">
                  {[
                    { label: 'Allow PDF Download', checked: allowDownload, set: setAllowDownload },
                    { label: 'Allow Printing', checked: allowPrint, set: setAllowPrint },
                    { label: 'Allow AI Assistant', checked: allowAiAssistant, set: setAllowAiAssistant }
                  ].map((toggle) => (
                    <label key={toggle.label} className="flex items-center justify-between text-xs font-semibold text-[#0A1128] cursor-pointer">
                      <span>{toggle.label}</span>
                      <input
                        type="checkbox"
                        checked={toggle.checked}
                        onChange={(e) => toggle.set(e.target.checked)}
                        className="w-4 h-4 accent-[#0145F2]"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="publish-access-mode" className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5">
                    Access Policy Mode
                  </label>
                  <select
                    id="publish-access-mode"
                    value={accessMode}
                    onChange={(e) => setAccessMode(e.target.value as AccessMode)}
                    className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs font-semibold text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
                  >
                    <option value="public_link">Public / Instant Link</option>
                    <option value="passcode">Passcode Protected</option>
                    <option value="lead_gate">Lead-Capture Gate</option>
                    <option value="org_sso">Organization SSO</option>
                    <option value="grant_only">Authorized Member Grants Only</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="publish-allowed-origins" className="block text-xs font-bold text-[#0A1128] uppercase tracking-wider mb-1.5">
                    Domain-Locked Embeds (CSP Origins)
                  </label>
                  <input
                    id="publish-allowed-origins"
                    type="text"
                    value={allowedOriginsInput}
                    onChange={(e) => setAllowedOriginsInput(e.target.value)}
                    placeholder="https://docs.company.com, https://portal.client.com"
                    className="w-full px-3.5 py-2.5 bg-[#FFFFFF] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] placeholder:text-[#5A657D] focus:outline-none focus:border-[#0145F2]"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveBookSecurity()}
                  className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition shadow-card disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Access Controls'}
                </button>
              </div>

              <div className="pt-4 border-t border-[#DCE3EC] space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0A1128] uppercase tracking-wider">
                  <Users className="w-3.5 h-3.5 text-[#0145F2]" />
                  Authorized Member Access Grants
                </div>
                <form onSubmit={handleAddMemberGrant} className="flex gap-2">
                  <input
                    type="email"
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="member@company.com"
                    className="flex-1 px-3.5 py-2.5 bg-[#EDF1F5] border border-[#DCE3EC] rounded-lg text-xs text-[#0A1128] focus:outline-none focus:border-[#0145F2]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Grant
                  </button>
                </form>

                {grants.length > 0 && (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {grants.map((g) => (
                      <div key={g.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#EDF1F5] text-xs">
                        <span className="font-medium text-[#0A1128]">
                          {g.granteeEmail || g.granteeUserId || g.granteeGroupId}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleRemoveGrant(g.id)}
                          className="text-red-700 hover:text-red-800 p-1"
                          aria-label="Remove grant"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'embed' && (
            <div className="space-y-4">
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
              <button
                onClick={() => copyToClipboard(iframeSnippet, 'embed')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-[#FFFFFF] text-xs font-bold transition"
              >
                {copiedEmbed ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedEmbed ? 'Copied Snippet' : 'Copy Embed Code'}
              </button>
            </div>
          )}

          {activeTab === 'social' && (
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
          )}
        </div>
      </div>
    </div>
  );
};
