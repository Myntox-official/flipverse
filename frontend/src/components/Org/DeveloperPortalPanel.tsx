import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Key, Terminal, Trash2, Webhook } from 'lucide-react';
import { api } from '../../services/api';
import { getErrorMessage } from '../../utils/errors';

export interface DeveloperPortalPanelProps {
  orgId?: string;
  onNotify?: (text: string, kind?: 'success' | 'error') => void;
}

const API_SCOPES = ['flipbooks:read', 'flipbooks:write', 'analytics:read'] as const;
const WEBHOOK_EVENTS = ['flipbook.ready', 'lead.captured', 'analytics.milestone'] as const;

export const DeveloperPortalPanel: React.FC<DeveloperPortalPanelProps> = ({ orgId, onNotify }) => {
  const [keyName, setKeyName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['flipbooks:read', 'analytics:read']);
  const [mintingKey, setMintingKey] = useState(false);
  const [mintedKey, setMintedKey] = useState<{ apiKey: string; prefix: string; scopes: string[] } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState<'key' | 'webhook' | null>(null);
  const [existingKeys, setExistingKeys] = useState<
    Array<{ id: string; name: string; keyPrefix: string; scopes: string[]; createdAt: string }>
  >([]);

  const [webhookUrl, setWebhookUrl] = useState('');
  const [events, setEvents] = useState<string[]>(['flipbook.ready', 'lead.captured']);
  const [creatingWebhook, setCreatingWebhook] = useState(false);
  const [createdWebhook, setCreatedWebhook] = useState<{
    id: string;
    url: string;
    events: string[];
    secret: string;
  } | null>(null);
  const [existingWebhooks, setExistingWebhooks] = useState<
    Array<{ id: string; url: string; events: string[]; active: boolean; createdAt: string }>
  >([]);

  const loadCredentials = useCallback(async () => {
    const [keysRes, hooksRes] = await Promise.all([api.listApiKeys(orgId), api.listWebhooks(orgId)]);
    setExistingKeys(keysRes.keys || []);
    setExistingWebhooks(hooksRes.webhooks || []);
  }, [orgId]);

  useEffect(() => {
    void loadCredentials();
  }, [loadCredentials]);

  const toggleItem = (list: string[], value: string, setter: React.Dispatch<React.SetStateAction<string[]>>) => {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const handleCopy = async (text: string, which: 'key' | 'webhook') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSecret(which);
      setTimeout(() => setCopiedSecret(null), 2000);
    } catch {
      onNotify?.('Copy failed — please select and copy manually.', 'error');
    }
  };

  const handleMintKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    setMintingKey(true);
    try {
      const res = await api.createApiKey({
        orgId,
        name: keyName.trim(),
        scopes: scopes.length > 0 ? scopes : ['flipbooks:read']
      });
      setMintedKey(res);
      setKeyName('');
      onNotify?.('API key minted. Store it now — it will only be displayed once.');
      await loadCredentials();
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to mint API key.'), 'error');
    } finally {
      setMintingKey(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    try {
      await api.revokeApiKey(keyId, orgId);
      setExistingKeys((prev) => prev.filter((k) => k.id !== keyId));
      onNotify?.('API key revoked immediately.');
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to revoke API key.'), 'error');
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookUrl.trim()) return;
    setCreatingWebhook(true);
    try {
      const res = await api.registerWebhook({
        orgId,
        url: webhookUrl.trim(),
        events: events.length > 0 ? events : ['flipbook.ready']
      });
      setCreatedWebhook(res.webhook);
      setWebhookUrl('');
      onNotify?.('Webhook endpoint registered.');
      await loadCredentials();
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to register webhook endpoint.'), 'error');
    } finally {
      setCreatingWebhook(false);
    }
  };

  const handleDeleteWebhook = async (webhookId: string) => {
    try {
      await api.deleteWebhook(webhookId, orgId);
      setExistingWebhooks((prev) => prev.filter((w) => w.id !== webhookId));
      onNotify?.('Webhook endpoint removed.');
    } catch (err: unknown) {
      onNotify?.(getErrorMessage(err, 'Failed to remove webhook endpoint.'), 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-[#DCE3EC] pb-4">
          <div className="w-10 h-10 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center">
            <Key className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#0A1128]">REST API Keys (`/v1/flipbooks`)</h2>
            <p className="text-xs text-[#5A657D]">
              Authenticate headless CMS, CRM, and CI/CD pipelines with scoped Bearer keys.
            </p>
          </div>
        </div>

        <form onSubmit={handleMintKey} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="dev-key-name" className="block text-xs font-bold text-[#0A1128]">
              Key Label
            </label>
            <input
              id="dev-key-name"
              type="text"
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="e.g., Marketing CMS Sync"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] placeholder:text-[#5A657D] focus:outline-none focus:border-[#0145F2]"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-bold text-[#0A1128]">Scopes</span>
            <div className="flex flex-wrap gap-2">
              {API_SCOPES.map((scope) => {
                const selected = scopes.includes(scope);
                return (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => toggleItem(scopes, scope, setScopes)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition ${
                      selected
                        ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                        : 'bg-[#EDF1F5] border-[#DCE3EC] text-[#5A657D] hover:text-[#0A1128]'
                    }`}
                  >
                    {scope}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={mintingKey || !keyName.trim()}
            className="w-full min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold shadow-card transition"
          >
            <Key className="w-3.5 h-3.5" />
            <span>{mintingKey ? 'Minting...' : 'Create API Key'}</span>
          </button>
        </form>

        {mintedKey && (
          <div className="p-4 rounded-lg bg-[#ECFDF5] border border-[#059669]/25 space-y-2">
            <div className="flex items-center justify-between text-xs font-extrabold text-[#059669]">
              <span>Copy Secret API Key (Shown Once)</span>
              <button
                type="button"
                onClick={() => void handleCopy(mintedKey.apiKey, 'key')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#FFFFFF] border border-[#059669]/30 text-[#0A1128]"
              >
                {copiedSecret === 'key' ? <Check className="w-3 h-3 text-[#059669]" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSecret === 'key' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="font-mono text-[11px] text-[#0A1128] break-all bg-[#FFFFFF] p-2.5 rounded border border-[#DCE3EC]">
              {mintedKey.apiKey}
            </div>
          </div>
        )}

        {existingKeys.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#0A1128]">
              Active API Keys ({existingKeys.length})
            </div>
            <div className="rounded-lg border border-[#DCE3EC] divide-y divide-[#DCE3EC]">
              {existingKeys.map((k) => (
                <div key={k.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[#0A1128] truncate">{k.name}</div>
                    <div className="font-mono text-[11px] text-[#5A657D]">
                      {k.keyPrefix}••• ({k.scopes.join(', ')})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevokeKey(k.id)}
                    aria-label={`Revoke ${k.name}`}
                    className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="p-3.5 rounded-lg bg-[#0A1128] text-[#FFFFFF] space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#93C5FD]">
            <Terminal className="w-3.5 h-3.5" />
            <span>Quickstart Example</span>
          </div>
          <pre className="font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap">
{`curl -H "Authorization: Bearer <YOUR_API_KEY>" \\
  "${window.location.origin}/v1/flipbooks"`}
          </pre>
        </div>
      </section>

      <section className="bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-6 space-y-5">
        <div className="flex items-center gap-3 border-b border-[#DCE3EC] pb-4">
          <div className="w-10 h-10 rounded-lg bg-[#E0E8FF] text-[#0145F2] flex items-center justify-center">
            <Webhook className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#0A1128]">Signed Outbound Webhooks</h2>
            <p className="text-xs text-[#5A657D]">
              Receive HMAC-SHA256 signed event notifications (`X-Flipverse-Signature`).
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateWebhook} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="dev-webhook-url" className="block text-xs font-bold text-[#0A1128]">
              HTTPS Endpoint URL
            </label>
            <input
              id="dev-webhook-url"
              type="url"
              required
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://api.yourcompany.com/webhooks/flipverse"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] text-xs text-[#0A1128] placeholder:text-[#5A657D] focus:outline-none focus:border-[#0145F2]"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-bold text-[#0A1128]">Subscribed Events</span>
            <div className="flex flex-wrap gap-2">
              {WEBHOOK_EVENTS.map((ev) => {
                const selected = events.includes(ev);
                return (
                  <button
                    key={ev}
                    type="button"
                    onClick={() => toggleItem(events, ev, setEvents)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition ${
                      selected
                        ? 'bg-[#E0E8FF] border-[#0145F2] text-[#0145F2]'
                        : 'bg-[#EDF1F5] border-[#DCE3EC] text-[#5A657D] hover:text-[#0A1128]'
                    }`}
                  >
                    {ev}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={creatingWebhook || !webhookUrl.trim()}
            className="w-full min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] disabled:opacity-50 text-[#FFFFFF] text-xs font-bold shadow-card transition"
          >
            <Webhook className="w-3.5 h-3.5" />
            <span>{creatingWebhook ? 'Registering...' : 'Register Webhook'}</span>
          </button>
        </form>

        {createdWebhook && (
          <div className="p-4 rounded-lg bg-[#ECFDF5] border border-[#059669]/25 space-y-2">
            <div className="flex items-center justify-between text-xs font-extrabold text-[#059669]">
              <span>Webhook Signing Secret (Shown Once)</span>
              <button
                type="button"
                onClick={() => void handleCopy(createdWebhook.secret, 'webhook')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#FFFFFF] border border-[#059669]/30 text-[#0A1128]"
              >
                {copiedSecret === 'webhook' ? <Check className="w-3 h-3 text-[#059669]" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSecret === 'webhook' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="font-mono text-[11px] text-[#0A1128] break-all bg-[#FFFFFF] p-2.5 rounded border border-[#DCE3EC]">
              {createdWebhook.secret}
            </div>
          </div>
        )}

        {existingWebhooks.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#0A1128]">
              Registered Webhooks ({existingWebhooks.length})
            </div>
            <div className="rounded-lg border border-[#DCE3EC] divide-y divide-[#DCE3EC]">
              {existingWebhooks.map((w) => (
                <div key={w.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[#0A1128] truncate">{w.url}</div>
                    <div className="text-[11px] text-[#5A657D]">{w.events.join(', ')}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteWebhook(w.id)}
                    aria-label={`Remove webhook ${w.url}`}
                    className="p-1.5 rounded-lg text-[#5A657D] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
