import React, { useState } from 'react';
import {
  Activity,
  Check,
  Cpu,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { encryptLocalSecret, removeLocalSecret } from '../../services/vaultDb';

export const ApiHub: React.FC = () => {
  const {
    providers,
    updateProviderState,
    usageRecords,
    selectedModel,
    setSelectedModel,
    addLog,
  } = useOSStore();

  const [draftSecrets, setDraftSecrets] = useState<Record<string, string>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<string>('');
  const [testingOllama, setTestingOllama] = useState(false);

  const totalTokens = usageRecords.reduce((acc, r) => acc + r.totalTokens, 0);
  const totalPromptTokens = usageRecords.reduce((acc, r) => acc + r.promptTokens, 0);
  const totalCompletionTokens = usageRecords.reduce((acc, r) => acc + r.completionTokens, 0);
  const totalCostUsd = usageRecords.reduce((acc, r) => acc + r.estimatedCostUsd, 0);

  const handleSaveLocalCredential = async (providerId: string, providerName: string) => {
    const val = (draftSecrets[providerId] ?? '').trim();
    if (!val) return;
    await encryptLocalSecret(providerId, val);
    updateProviderState(providerId, { hasLocalCredential: true, enabled: true });
    setDraftSecrets((prev) => ({ ...prev, [providerId]: '' }));
    setSavedNotice(providerId);
    addLog('success', 'VAULT', `Encrypted ${providerName} credential with AES-256-GCM in local IndexedDB.`);
    window.setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleClearLocalCredential = async (providerId: string, providerName: string) => {
    await removeLocalSecret(providerId);
    updateProviderState(providerId, { hasLocalCredential: false, enabled: false });
    addLog('warn', 'VAULT', `Removed local encrypted credential for ${providerName}.`);
  };

  const handleTestOllama = async () => {
    setTestingOllama(true);
    setOllamaStatus('Probing http://localhost:11434/api/tags ...');
    try {
      const res = await fetch('http://localhost:11434/api/tags');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const count = Array.isArray(data.models) ? data.models.length : 0;
      setOllamaStatus(`Connected! Found ${count} local Ollama model(s) ready for offline inference.`);
      addLog('success', 'OLLAMA', `Local Ollama verified (${count} models available).`);
    } catch {
      setOllamaStatus('Ollama not reachable on localhost:11434. Start Ollama locally with OLLAMA_ORIGINS=* to enable browser offline routing.');
      addLog('warn', 'OLLAMA', 'Local Ollama daemon not running on localhost:11434.');
    } finally {
      setTestingOllama(false);
    }
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">Universal AI Brain, Smart Router &amp; Token Tracker</h1>
          <p className="text-xs text-[#94A3B8]">
            Managed Gemini Server Engine runs automatically; optional companion provider profiles are encrypted locally with Web Crypto AES-256-GCM.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#00FF88] font-mono">
          <ShieldCheck className="w-4 h-4" />
          <span>AES-256-GCM Local Vault</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6 space-y-5">
        {/* Real-Time Token & Cost Summary Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="cyber-panel rounded-2xl p-4">
            <div className="text-xs text-[#94A3B8]">Total Tokens Processed</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#F8FAFC] mt-1">
              {totalTokens.toLocaleString()}
            </div>
            <div className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
              {totalPromptTokens.toLocaleString()} in · {totalCompletionTokens.toLocaleString()} out
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4">
            <div className="text-xs text-[#94A3B8]">Estimated Session Cost</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#00FF88] mt-1">
              ${totalCostUsd.toFixed(4)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              Across {usageRecords.length} logged requests
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4">
            <div className="text-xs text-[#94A3B8]">Active Router Policy</div>
            <div className="text-base font-semibold text-[#00F0FF] mt-1.5 truncate">
              {selectedModel === 'auto' ? 'Smart Auto-Router' : selectedModel}
            </div>
            <div className="text-[11px] text-[#94A3B8] mt-1">
              Fast cmds → Flash-Lite · Coding → Gemini 4 Flash
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4 flex flex-col justify-between">
            <div className="text-xs text-[#94A3B8]">Offline Local Engine</div>
            <button
              type="button"
              disabled={testingOllama}
              onClick={() => void handleTestOllama()}
              className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testingOllama ? 'animate-spin' : ''}`} />
              <span>Probe Local Ollama</span>
            </button>
          </div>
        </section>

        {ollamaStatus && (
          <div className="p-3 rounded-xl bg-[#0D1117] border border-white/[0.08] text-xs font-mono text-[#CBD5E1]">
            {ollamaStatus}
          </div>
        )}

        {/* Smart Auto-Model Router Selection */}
        <section className="cyber-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#00F0FF]" />
              <span>Smart Auto-Model Router</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {[
              { id: 'auto', title: 'Smart Auto-Router', detail: 'Automatically matches simple device cmds to Flash-Lite and coding/research to Gemini 4 Flash.' },
              { id: 'gemini-4-hydrogen', title: 'Gemini 4 Flash', detail: 'Force balanced high-capability reasoning for every prompt.' },
              { id: 'gemini-3.5-flash-lite', title: 'Gemini Flash-Lite', detail: 'Lowest latency & minimal token footprint for rapid voice actions.' },
              { id: 'ollama-local', title: 'Local Ollama', detail: 'Route Command Hub directly to localhost:11434 with zero cloud calls.' },
            ].map((route) => (
              <button
                key={route.id}
                type="button"
                onClick={() => setSelectedModel(route.id)}
                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                  selectedModel === route.id
                    ? 'bg-[#00F0FF]/12 border-[#00F0FF]/45'
                    : 'bg-[#05050A]/75 border-white/[0.08] hover:border-white/20'
                }`}
              >
                <div className="text-xs font-semibold text-[#F8FAFC]">{route.title}</div>
                <div className="text-[11px] text-[#94A3B8] mt-1 leading-snug">{route.detail}</div>
              </button>
            ))}
          </div>
        </section>

        {/* Multi-Provider Hub (Built-in Gemini + Companion Local Encrypted Providers) */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Multi-Provider Routing Registry</h2>
            <span className="text-[11px] text-[#94A3B8]">
              Transparent pricing: built-in Gemini is quota-limited (not unlimited free); local Ollama is ₹0 offline.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {providers.map((prov) => {
              const tierLabel =
                prov.pricingTier === 'local'
                  ? 'Free Local (₹0)'
                  : prov.pricingTier === 'paid'
                    ? 'Paid API'
                    : 'Quota-Limited Free / Paid';
              const tierColor =
                prov.pricingTier === 'local'
                  ? 'text-[#00FF88]'
                  : prov.pricingTier === 'paid'
                    ? 'text-[#FFB800]'
                    : 'text-[#00F0FF]';

              return (
                <div key={prov.id} className="cyber-panel rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#F8FAFC]">{prov.name}</div>
                      <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                        {prov.defaultModel} · ${prov.costPer1MTokens.toFixed(2)} / 1M ·{' '}
                        <span className={tierColor}>{tierLabel}</span>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-mono shrink-0 ${
                        prov.category === 'managed' || prov.hasLocalCredential || prov.category === 'local'
                          ? 'text-[#00FF88]'
                          : 'text-[#64748B]'
                      }`}
                    >
                      {prov.category === 'managed'
                        ? 'Built-in Active'
                        : prov.category === 'local'
                          ? 'Local Endpoint'
                          : prov.hasLocalCredential
                            ? 'Encrypted in Vault'
                            : 'Standby'}
                    </span>
                  </div>

                  <p className="text-xs text-[#94A3B8] leading-relaxed">{prov.notes}</p>

                {/* Built-in Gemini never asks for an API key; external companion providers allow local AES-GCM vault storage */}
                {prov.category === 'cloud' && (
                  <div className="flex items-center gap-2 pt-1">
                    <div className="relative flex-1">
                      <Lock className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        value={draftSecrets[prov.id] ?? ''}
                        onChange={(e) =>
                          setDraftSecrets((prev) => ({ ...prev, [prov.id]: e.target.value }))
                        }
                        placeholder={
                          prov.hasLocalCredential
                            ? 'Stored (AES-256-GCM) · enter to rotate'
                            : `Local ${prov.name} token (AES-GCM encrypted)...`
                        }
                        className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl pl-8 pr-3 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSaveLocalCredential(prov.id, prov.name)}
                      className="px-3 py-1.5 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {savedNotice === prov.id ? <Check className="w-3.5 h-3.5" /> : 'Encrypt'}
                    </button>
                    {prov.hasLocalCredential && (
                      <button
                        type="button"
                        onClick={() => void handleClearLocalCredential(prov.id, prov.name)}
                        title="Remove encrypted credential"
                        className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Usage History Table */}
        <section className="cyber-panel rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#00F0FF]" />
              <span>Real-Time Usage Ledger</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
              {usageRecords.length} entries
            </span>
          </div>

          {usageRecords.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#94A3B8]">
              No AI requests logged yet. Send a command in Command Hub, Dev Studio, or Agent Swarm to inspect live token metrics.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[#94A3B8]">
                    <th className="py-2.5 px-4 font-medium">Time</th>
                    <th className="py-2.5 px-4 font-medium">Feature</th>
                    <th className="py-2.5 px-4 font-medium">Model</th>
                    <th className="py-2.5 px-4 font-medium text-right">Tokens</th>
                    <th className="py-2.5 px-4 font-medium text-right">Est. Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {usageRecords.slice(0, 20).map((row) => (
                    <tr key={row.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 px-4 text-[#94A3B8]">
                        {new Date(row.timestamp).toLocaleTimeString('en-GB', { hour12: false })}
                      </td>
                      <td className="py-2 px-4 font-sans text-[#F8FAFC]">{row.feature}</td>
                      <td className="py-2 px-4 text-[#00F0FF]">{row.model}</td>
                      <td className="py-2 px-4 text-right text-[#CBD5E1]">
                        {row.totalTokens.toLocaleString()}
                      </td>
                      <td className="py-2 px-4 text-right text-[#00FF88]">
                        ${row.estimatedCostUsd.toFixed(5)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
