import React, { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  PlugZap,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { decryptLocalSecret, encryptLocalSecret, removeLocalSecret } from '../../services/vaultDb';
import { MODEL_MARKETPLACE, type ModelCapability } from '../../data/modelMarketplace';

type MarketplaceFilter = 'all' | 'free' | 'local' | ModelCapability;

export const ApiHub: React.FC = () => {
  const {
    providers,
    updateProviderState,
    usageRecords,
    selectedModel,
    setSelectedModel,
    freeAiMode,
    setFreeAiMode,
    selectedOllamaModel,
    setSelectedOllamaModel,
    customOpenAiBaseUrl,
    customOpenAiModel,
    setCustomOpenAiConfig,
    addLog,
  } = useOSStore();

  const [draftSecrets, setDraftSecrets] = useState<Record<string, string>>({});
  const [revealSecret, setRevealSecret] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<Record<string, boolean>>({});
  const [providerTestResults, setProviderTestResults] = useState<
    Record<string, { ok: boolean; message: string; models?: string[] }>
  >({});

  // Ollama discovery state
  const [ollamaStatus, setOllamaStatus] = useState<string>('');
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [testingOllama, setTestingOllama] = useState(false);

  // Marketplace filter/search state
  const [marketQuery, setMarketQuery] = useState('');
  const [marketFilter, setMarketFilter] = useState<MarketplaceFilter>('all');

  // Custom endpoint draft inputs
  const [customUrlInput, setCustomUrlInput] = useState(customOpenAiBaseUrl);
  const [customModelInput, setCustomModelInput] = useState(customOpenAiModel);

  const totalTokens = usageRecords.reduce((acc, r) => acc + r.totalTokens, 0);
  const totalPromptTokens = usageRecords.reduce((acc, r) => acc + r.promptTokens, 0);
  const totalCompletionTokens = usageRecords.reduce((acc, r) => acc + r.completionTokens, 0);
  const totalCostUsd = usageRecords.reduce((acc, r) => acc + r.estimatedCostUsd, 0);

  const filteredMarketplace = useMemo(() => {
    const q = marketQuery.trim().toLowerCase();
    return MODEL_MARKETPLACE.filter((m) => {
      if (marketFilter === 'free' && !m.isFreeEligible) return false;
      if (marketFilter === 'local' && m.pricingTier !== 'local_free') return false;
      if (
        marketFilter !== 'all' &&
        marketFilter !== 'free' &&
        marketFilter !== 'local' &&
        !m.capabilities.includes(marketFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        m.modelId.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [marketQuery, marketFilter]);

  const handleSaveLocalCredential = async (providerId: string, providerName: string) => {
    const val = (draftSecrets[providerId] ?? '').trim();
    if (!val) return;
    const maskedHint = await encryptLocalSecret(providerId, val);
    updateProviderState(providerId, {
      hasLocalCredential: true,
      enabled: true,
      maskedHint,
    });
    setDraftSecrets((prev) => ({ ...prev, [providerId]: '' }));
    setRevealSecret((prev) => ({ ...prev, [providerId]: false }));
    setSavedNotice(providerId);
    addLog('success', 'VAULT', `Encrypted ${providerName} credential with AES-256-GCM (${maskedHint}).`);
    window.setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleClearLocalCredential = async (providerId: string, providerName: string) => {
    await removeLocalSecret(providerId);
    updateProviderState(providerId, {
      hasLocalCredential: false,
      enabled: false,
      maskedHint: undefined,
    });
    setProviderTestResults((prev) => {
      const next = { ...prev };
      delete next[providerId];
      return next;
    });
    addLog('warn', 'VAULT', `Removed local encrypted credential for ${providerName}.`);
  };

  const handleTestProvider = async (providerId: string, providerName: string) => {
    setTestingProvider((prev) => ({ ...prev, [providerId]: true }));
    try {
      let apiKey = (draftSecrets[providerId] ?? '').trim();
      if (!apiKey && providerId !== 'gemini-managed') {
        apiKey = (await decryptLocalSecret(providerId)) ?? '';
      }

      if (providerId === 'custom-openai') {
        setCustomOpenAiConfig(customUrlInput.trim(), customModelInput.trim() || 'custom');
      }

      const res = await apiClient.testProvider({
        providerId,
        apiKey: apiKey || undefined,
        customBaseUrl: providerId === 'custom-openai' ? customUrlInput.trim() : undefined,
      });

      setProviderTestResults((prev) => ({
        ...prev,
        [providerId]: { ok: res.ok, message: res.message, models: res.models },
      }));
      addLog(res.ok ? 'success' : 'error', 'PROVIDER', `${providerName}: ${res.message}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection test failed.';
      setProviderTestResults((prev) => ({
        ...prev,
        [providerId]: { ok: false, message: msg },
      }));
      addLog('error', 'PROVIDER', `${providerName}: ${msg}`);
    } finally {
      setTestingProvider((prev) => ({ ...prev, [providerId]: false }));
    }
  };

  const handleTestOllama = async () => {
    setTestingOllama(true);
    setOllamaStatus('Probing http://localhost:11434/api/tags ...');
    try {
      const res = await fetch('http://localhost:11434/api/tags');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const models: string[] = Array.isArray(data.models)
        ? data.models.map((m: { name?: string }) => String(m.name ?? '')).filter(Boolean)
        : [];
      setOllamaModels(models);
      if (models.length > 0 && !models.includes(selectedOllamaModel)) {
        setSelectedOllamaModel(models[0]);
      }
      setOllamaStatus(
        models.length > 0
          ? `Connected! Discovered ${models.length} local model(s): ${models.slice(0, 5).join(', ')}.`
          : 'Connected to Ollama, but no pulled models found. Run `ollama pull llama3.2`.'
      );
      addLog('success', 'OLLAMA', `Local Ollama verified (${models.length} model(s)).`);
    } catch {
      setOllamaStatus(
        'Ollama not reachable on localhost:11434. Start Ollama locally (`OLLAMA_ORIGINS=* ollama serve`) for ₹0 offline inference.'
      );
      addLog('warn', 'OLLAMA', 'Local Ollama daemon not reachable on localhost:11434.');
    } finally {
      setTestingOllama(false);
    }
  };

  const toRoutePreference = (providerId: string, modelId: string, id: string): string => {
    if (id === 'auto' || id === 'gemini-4-hydrogen' || id === 'gemini-3.5-flash-lite' || id === 'ollama-local') {
      return id;
    }
    if (providerId === 'custom-openai') {
      return `custom-openai:${customModelInput.trim() || customOpenAiModel || 'custom'}`;
    }
    return `${providerId}:${modelId}`;
  };

  const handleSelectMarketplaceModel = (m: (typeof MODEL_MARKETPLACE)[number]) => {
    if (freeAiMode && !m.isFreeEligible) {
      addLog('warn', 'FREE-AI', `Blocked paid model "${m.displayName}" because Free AI Mode is enabled.`);
      return;
    }
    const route = toRoutePreference(m.providerId, m.modelId, m.id);
    if (
      m.providerId !== 'gemini-managed' &&
      m.providerId !== 'ollama' &&
      !providers.find((p) => p.id === m.providerId)?.hasLocalCredential
    ) {
      addLog(
        'warn',
        'MODEL',
        `Selected ${m.displayName}, add your ${m.providerName} API key below before sending messages.`
      );
    }
    setSelectedModel(route);
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">AI Model Marketplace &amp; API Key Manager</h1>
          <p className="text-xs text-[#94A3B8]">
            Verified multi-provider routing across Built-in Gemini, Local Ollama, Groq, OpenRouter, and Custom HTTPS endpoints.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setFreeAiMode(!freeAiMode)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
              freeAiMode
                ? 'bg-[#00FF88]/15 border-[#00FF88]/45 text-[#00FF88]'
                : 'bg-[#FFB800]/12 border-[#FFB800]/40 text-[#FFB800]'
            }`}
          >
            {freeAiMode ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
            <span>Free AI Mode: {freeAiMode ? 'ON (Strict)' : 'OFF'}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6 space-y-5">
        {/* Free AI Mode Policy Banner */}
        <section className="p-3.5 rounded-2xl bg-[#05050A]/80 border border-[#00F0FF]/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-[#F8FAFC] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#00F0FF]" />
              <span>
                {freeAiMode
                  ? 'Free AI Mode Active — Commercial Paid APIs Blocked'
                  : 'Hybrid Mode Active — Free + Commercial Paid APIs Allowed'}
              </span>
            </div>
            <p className="text-[#94A3B8]">
              {freeAiMode
                ? 'FURQUAN AI never silently switches to paid models and never claims unlimited free AI. Quota-free offline execution is available via Local Ollama.'
                : 'Paid providers (OpenAI, Anthropic, DeepSeek, Perplexity) are unlocked when you provide your encrypted API key below.'}
            </p>
          </div>
          <span className="font-mono text-[11px] text-[#00F0FF] px-2.5 py-1 rounded-lg bg-[#00F0FF]/10 border border-[#00F0FF]/30">
            Active: {selectedModel}
          </span>
        </section>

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
            <div className="text-xs text-[#94A3B8]">Estimated API Cost</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#00FF88] mt-1">
              ${totalCostUsd.toFixed(4)}
            </div>
            <div className="text-[11px] text-[#64748B] mt-0.5">
              Across {usageRecords.length} logged requests
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4">
            <div className="text-xs text-[#94A3B8]">Active Route</div>
            <div className="text-sm font-semibold text-[#00F0FF] mt-1.5 truncate" title={selectedModel}>
              {selectedModel === 'auto' ? 'Smart Auto-Router' : selectedModel}
            </div>
            <div className="text-[11px] text-[#94A3B8] mt-1">
              AES-256-GCM Encrypted Vault
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4 flex flex-col justify-between">
            <div className="text-xs text-[#94A3B8]">Local Ollama (₹0 Offline)</div>
            <div className="flex items-center gap-1.5 mt-2">
              {ollamaModels.length > 0 && (
                <select
                  value={selectedOllamaModel}
                  onChange={(e) => setSelectedOllamaModel(e.target.value)}
                  className="flex-1 min-w-0 bg-[#05050A] border border-white/[0.1] rounded-lg px-2 py-1.5 text-[11px] font-mono text-[#F8FAFC]"
                >
                  {ollamaModels.map((om) => (
                    <option key={om} value={om}>
                      {om}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={testingOllama}
                onClick={() => void handleTestOllama()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingOllama ? 'animate-spin' : ''}`} />
                <span>{ollamaModels.length > 0 ? 'Refresh' : 'Probe Ollama'}</span>
              </button>
            </div>
          </div>
        </section>

        {ollamaStatus && (
          <div className="p-3 rounded-xl bg-[#0D1117] border border-white/[0.08] text-xs font-mono text-[#CBD5E1]">
            {ollamaStatus}
          </div>
        )}

        {/* AI Model Marketplace */}
        <section className="cyber-panel rounded-2xl p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#00F0FF]" />
              <span>AI Model Marketplace ({filteredMarketplace.length})</span>
            </h2>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
                placeholder="Filter models, capabilities..."
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All Models' },
                { id: 'free', label: 'Free-Tier / Local' },
                { id: 'local', label: 'Offline ₹0' },
                { id: 'coding', label: 'Coding' },
                { id: 'reasoning', label: 'Reasoning' },
                { id: 'vision', label: 'Vision' },
                { id: 'fast', label: 'Low Latency' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setMarketFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                  marketFilter === f.id
                    ? 'bg-[#00F0FF]/15 border-[#00F0FF]/45 text-[#00F0FF]'
                    : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredMarketplace.map((m) => {
              const route = toRoutePreference(m.providerId, m.modelId, m.id);
              const isSelected = selectedModel === route;
              const blockedByFreeMode = freeAiMode && !m.isFreeEligible;
              const provState = providers.find((p) => p.id === m.providerId);
              const needsKey =
                m.providerId !== 'gemini-managed' &&
                m.providerId !== 'ollama' &&
                !provState?.hasLocalCredential;

              return (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 transition-colors ${
                    isSelected
                      ? 'bg-[#00F0FF]/10 border-[#00F0FF]/55'
                      : 'bg-[#05050A]/80 border-white/[0.08]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#F8FAFC] truncate">{m.displayName}</div>
                        <div className="text-[11px] font-mono text-[#94A3B8] truncate">
                          {m.providerName} · {m.contextLimit}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                          m.pricingTier === 'local_free'
                            ? 'bg-[#00FF88]/10 border-[#00FF88]/35 text-[#00FF88]'
                            : m.pricingTier === 'free_quota'
                              ? 'bg-[#00F0FF]/10 border-[#00F0FF]/35 text-[#00F0FF]'
                              : 'bg-[#FFB800]/10 border-[#FFB800]/35 text-[#FFB800]'
                        }`}
                      >
                        {m.pricingTier === 'local_free'
                          ? 'LOCAL ₹0'
                          : m.pricingTier === 'free_quota'
                            ? 'FREE TIER'
                            : 'PAID'}
                      </span>
                    </div>

                    <p className="text-[11px] text-[#CBD5E1] leading-snug">{m.description}</p>
                    <p className="text-[10px] text-[#94A3B8] leading-snug">{m.freeTierNote}</p>
                    {m.hardwareRequirement && (
                      <p className="text-[10px] font-mono text-[#00FF88]/90">{m.hardwareRequirement}</p>
                    )}

                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {m.capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-[#94A3B8]"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                    <span className="text-[10px] font-mono text-[#94A3B8]">
                      {needsKey ? 'Add API key below' : 'Ready'}
                    </span>
                    <button
                      type="button"
                      disabled={blockedByFreeMode}
                      onClick={() => handleSelectMarketplaceModel(m)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-[#00FF88] text-[#05050A]'
                          : 'bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] hover:bg-[#00F0FF]/25'
                      }`}
                    >
                      {blockedByFreeMode ? 'Paid Locked' : isSelected ? 'Active' : 'Use Model'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* API Key Manager & Live Connection Tester */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#00F0FF]" />
              <span>API Key Manager &amp; Custom Endpoint Settings</span>
            </h2>
            <span className="text-[11px] text-[#94A3B8]">
              Keys stay AES-256-GCM encrypted in IndexedDB; verified over TLS only during live tests/requests.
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
              const testRes = providerTestResults[prov.id];
              const isTesting = Boolean(testingProvider[prov.id]);
              const isRevealed = Boolean(revealSecret[prov.id]);

              return (
                <div key={prov.id} className="cyber-panel rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F8FAFC]">{prov.name}</div>
                      <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5 truncate">
                        {prov.id === 'custom-openai' ? customUrlInput : prov.endpoint} ·{' '}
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
                          ? 'Local Daemon'
                          : prov.hasLocalCredential
                            ? prov.maskedHint || 'Encrypted'
                            : 'No Key'}
                    </span>
                  </div>

                  <p className="text-xs text-[#94A3B8] leading-relaxed">{prov.notes}</p>

                  {prov.id === 'custom-openai' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="block text-[10px] font-mono text-[#94A3B8] mb-1">
                          Public HTTPS Base URL
                        </label>
                        <input
                          type="url"
                          value={customUrlInput}
                          onChange={(e) => {
                            setCustomUrlInput(e.target.value);
                            setCustomOpenAiConfig(e.target.value, customModelInput);
                          }}
                          placeholder="https://api.together.xyz/v1"
                          className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono text-[#94A3B8] mb-1">
                          Model ID
                        </label>
                        <input
                          type="text"
                          value={customModelInput}
                          onChange={(e) => {
                            setCustomModelInput(e.target.value);
                            setCustomOpenAiConfig(customUrlInput, e.target.value);
                          }}
                          placeholder="meta-llama/Llama-3.3-70B-Instruct-Turbo-Free"
                          className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                        />
                      </div>
                    </div>
                  )}

                  {prov.category === 'cloud' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <div className="relative flex-1 min-w-[180px]">
                        <Lock className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type={isRevealed ? 'text' : 'password'}
                          value={draftSecrets[prov.id] ?? ''}
                          onChange={(e) =>
                            setDraftSecrets((prev) => ({ ...prev, [prov.id]: e.target.value }))
                          }
                          placeholder={
                            prov.hasLocalCredential
                              ? `Stored (${prov.maskedHint || 'encrypted'}) · enter to replace`
                              : `Paste ${prov.name} API key...`
                          }
                          className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl pl-8 pr-8 py-1.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRevealSecret((prev) => ({ ...prev, [prov.id]: !prev[prov.id] }))
                          }
                          title={isRevealed ? 'Hide key' : 'Reveal draft key'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#CBD5E1] cursor-pointer"
                        >
                          {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSaveLocalCredential(prov.id, prov.name)}
                        className="px-3 py-1.5 rounded-xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {savedNotice === prov.id ? <Check className="w-3.5 h-3.5" /> : 'Save Key'}
                      </button>

                      <button
                        type="button"
                        disabled={isTesting}
                        onClick={() => void handleTestProvider(prov.id, prov.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-xs text-[#CBD5E1] cursor-pointer whitespace-nowrap"
                      >
                        <PlugZap className={`w-3.5 h-3.5 text-[#00F0FF] ${isTesting ? 'animate-pulse' : ''}`} />
                        <span>{isTesting ? 'Testing...' : 'Test'}</span>
                      </button>

                      {prov.hasLocalCredential && (
                        <button
                          type="button"
                          onClick={() => void handleClearLocalCredential(prov.id, prov.name)}
                          title="Delete stored key"
                          className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {prov.category === 'managed' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isTesting}
                        onClick={() => void handleTestProvider(prov.id, prov.name)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00FF88]/12 border border-[#00FF88]/35 text-[#00FF88] text-xs font-semibold cursor-pointer"
                      >
                        <Globe className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`} />
                        <span>{isTesting ? 'Testing Server Engine...' : 'Test Built-in Gemini'}</span>
                      </button>
                    </div>
                  )}

                  {testRes && (
                    <div
                      className={`p-2.5 rounded-xl text-[11px] font-mono border ${
                        testRes.ok
                          ? 'bg-[#00FF88]/8 border-[#00FF88]/30 text-[#00FF88]'
                          : 'bg-[#FF2A5F]/10 border-[#FF2A5F]/35 text-[#FDA4AF]'
                      }`}
                    >
                      <div>{testRes.message}</div>
                      {testRes.models && testRes.models.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {testRes.models.slice(0, 4).map((dm) => {
                            const route = `${prov.id}:${dm}`;
                            const blocked =
                              freeAiMode &&
                              (['openai', 'anthropic', 'deepseek', 'perplexity'].includes(prov.id) ||
                                (prov.id === 'openrouter' && !dm.endsWith(':free')));
                            return (
                              <button
                                key={dm}
                                type="button"
                                disabled={blocked}
                                onClick={() => setSelectedModel(route)}
                                className="px-2 py-0.5 rounded bg-black/40 border border-white/15 text-[#F8FAFC] hover:border-[#00F0FF] cursor-pointer disabled:opacity-40"
                              >
                                Use {dm}
                              </button>
                            );
                          })}
                        </div>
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
              No AI requests logged yet. Send a command in Command Hub, Dev Studio, or Agent Workspace to inspect live token metrics.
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
