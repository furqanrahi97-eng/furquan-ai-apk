import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Coins,
  DollarSign,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Users,
  Wrench,
} from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { useOSStore } from '../../store/useOSStore';
import type { MonetizationAnalytics, RemoteAdConfig } from '../../types/os';

export const AdminMonetizationDashboard: React.FC = () => {
  const {
    cloudUser,
    isAdmin,
    signInWithGoogle,
    monetizationConfig,
    updateMonetizationConfig,
    refreshMonetization,
    ssvStrictMode,
  } = useOSStore();

  const [analytics, setAnalytics] = useState<MonetizationAnalytics | null>(null);
  const [draftConfig, setDraftConfig] = useState<RemoteAdConfig>(monetizationConfig);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiClient.getAdminAnalytics();
      setAnalytics(data);
      setDraftConfig(data.config);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch admin analytics.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    setDraftConfig(monetizationConfig);
  }, [monetizationConfig]);

  useEffect(() => {
    if (isAdmin) {
      void loadAnalytics();
    }
  }, [isAdmin, loadAnalytics]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMsg(null);
    setErrorMsg(null);
    try {
      await updateMonetizationConfig(draftConfig);
      await loadAnalytics();
      setSaveMsg('Remote AdMob configuration saved & synced to Firestore.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  if (!cloudUser) {
    return (
      <div className="h-full overflow-y-auto p-6 flex items-center justify-center">
        <div className="max-w-md w-full rounded-2xl cyber-panel p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#00F0FF]/12 border border-[#00F0FF]/35 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#00F0FF]" />
          </div>
          <h1 className="text-lg font-bold text-[#F8FAFC]">Owner Admin Dashboard</h1>
          <p className="text-xs text-[#94A3B8] leading-relaxed">
            Sign in with your authorized owner Google account to access AdMob analytics, remote ad controls, daily credit tuning, and official Google AdMob revenue reporting.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full py-2.5 px-4 rounded-xl bg-[#00F0FF] text-[#05050A] font-semibold text-xs cursor-pointer"
          >
            Sign In with Owner Google Account
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="h-full overflow-y-auto p-6 flex items-center justify-center">
        <div className="max-w-md w-full rounded-2xl cyber-panel border border-[#FF2A5F]/35 p-6 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-[#FF2A5F] mx-auto" />
          <h1 className="text-base font-bold text-[#F8FAFC]">Admin Access Denied</h1>
          <p className="text-xs text-[#94A3B8] leading-relaxed">
            Signed in as <strong className="text-[#F8FAFC]">{cloudUser.email}</strong>. Only
            verified owner accounts configured in <code className="text-[#00F0FF]">ADMIN_EMAILS</code>{' '}
            can view analytics or modify AdMob Remote Configuration.
          </p>
          <button
            type="button"
            onClick={() => void refreshMonetization()}
            className="px-4 py-2 rounded-xl bg-white/[0.06] border border-white/[0.1] text-xs text-[#F8FAFC] cursor-pointer"
          >
            Re-verify Admin Token
          </button>
        </div>
      </div>
    );
  }

  const summary = analytics?.summary;
  const reporting = analytics?.admobReporting;
  const usageEntries = Object.entries(analytics?.usageStats ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-4 pb-20 md:pb-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-widest text-[#00F0FF]">
              FURQUAN AI · OWNER MONETIZATION CONSOLE
            </div>
            <h1 className="text-xl font-bold text-[#F8FAFC]">
              AdMob Analytics &amp; Remote Control
            </h1>
            <p className="text-xs text-[#94A3B8]">
              Ads-only monetization · Zero subscriptions · Verified owner:{' '}
              <span className="text-[#00FF88] font-mono">{cloudUser.email}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0D1117] border border-white/[0.1] hover:border-[#00F0FF]/45 text-xs font-medium text-[#F8FAFC] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#00F0FF] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Live Metrics</span>
          </button>
        </header>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#FF2A5F]/10 border border-[#FF2A5F]/35 text-xs text-[#FDA4AF] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF2A5F] mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {saveMsg && (
          <div className="p-3 rounded-xl bg-[#00FF88]/12 border border-[#00FF88]/35 text-xs text-[#00FF88] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveMsg}</span>
          </div>
        )}

        {/* Top KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="cyber-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Total Users</span>
              <Users className="w-4 h-4 text-[#00F0FF]" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-[#F8FAFC] tabular-nums">
              {summary?.totalUsers ?? '—'}
            </div>
            <div className="mt-1 text-[11px] text-[#00FF88] font-mono">
              DAU Today: {summary?.dailyActiveUsers ?? 0}
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Total Ad Impressions</span>
              <Eye className="w-4 h-4 text-[#0088FF]" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-[#F8FAFC] tabular-nums">
              {summary?.totalImpressions ?? '—'}
            </div>
            <div className="mt-1 text-[11px] text-[#94A3B8] font-mono">
              Banner {summary?.bannerImpressions ?? 0} · Int {summary?.interstitialImpressions ?? 0} · Open{' '}
              {summary?.appOpenImpressions ?? 0}
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Rewarded Completions</span>
              <Coins className="w-4 h-4 text-[#00FF88]" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-[#00FF88] tabular-nums">
              {summary?.rewardedCompletions ?? '—'}
            </div>
            <div className="mt-1 text-[11px] text-[#94A3B8]">
              Verified callback grants only
            </div>
          </div>

          <div className="cyber-panel rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Monthly AdMob Revenue</span>
              <DollarSign className="w-4 h-4 text-[#FFB800]" />
            </div>
            <div className="mt-2 text-2xl font-bold font-mono text-[#F8FAFC] tabular-nums">
              {reporting?.connected && reporting.monthlyEarnings !== null
                ? `${reporting.currencyCode} ${reporting.monthlyEarnings.toFixed(2)}`
                : 'Not Connected'}
            </div>
            <div className="mt-1 text-[11px] text-[#94A3B8] truncate">
              {reporting?.connected
                ? `${reporting.admobImpressions ?? 0} AdMob impressions`
                : 'Real Reporting API required'}
            </div>
          </div>
        </section>

        {/* Official Google AdMob Network Reporting API Panel + Feature Usage */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 cyber-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#00F0FF]" />
                <span>Official Google AdMob Reporting API</span>
              </h2>
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded ${
                  reporting?.connected
                    ? 'bg-[#00FF88]/15 text-[#00FF88]'
                    : 'bg-[#FFB800]/15 text-[#FFB800]'
                }`}
              >
                {reporting?.connected ? 'Connected' : 'Pending Credentials'}
              </span>
            </div>

            <p className="text-xs text-[#94A3B8] leading-relaxed">{reporting?.message}</p>

            {reporting?.connected && reporting.formatBreakdown.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {reporting.formatBreakdown.map((item) => (
                  <div
                    key={item.format}
                    className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08] flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#F8FAFC]">{item.format}</div>
                      <div className="text-[11px] text-[#94A3B8] font-mono">
                        {item.impressions} impressions
                      </div>
                    </div>
                    <div className="font-mono font-bold text-[#00FF88]">
                      ${item.earnings.toFixed(4)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-[#05050A] border border-white/[0.08] text-[11px] text-[#CBD5E1] space-y-1.5">
                <div className="font-semibold text-[#F8FAFC]">
                  How to display real Google AdMob earnings here:
                </div>
                <p className="text-[#94A3B8]">
                  Set <code className="text-[#00F0FF]">ADMOB_PUBLISHER_ID</code> (e.g.{' '}
                  <code>pub-XXXXXXXXXXXXXXXX</code>) and an OAuth token with{' '}
                  <code>https://www.googleapis.com/auth/admob.readonly</code> scope in{' '}
                  <code className="text-[#00F0FF]">ADMOB_REPORTING_ACCESS_TOKEN</code> on the
                  server. FURQUAN AI never displays simulated earnings.
                </p>
              </div>
            )}
          </section>

          <section className="lg:col-span-5 cyber-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#0088FF]" />
              <span>AI Feature Usage Telemetry</span>
            </h2>
            {usageEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#64748B]">
                No feature credit events recorded yet in this environment.
              </div>
            ) : (
              <div className="space-y-2.5">
                {usageEntries.slice(0, 6).map(([feature, count]) => {
                  const max = usageEntries[0]?.[1] || 1;
                  const pct = Math.max(8, Math.round((count / max) * 100));
                  return (
                    <div key={feature} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-mono text-[#CBD5E1]">{feature}</span>
                        <span className="font-mono text-[#00F0FF]">{count}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#0088FF] to-[#00F0FF]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Remote Configuration Form */}
        <form onSubmit={handleSaveConfig} className="cyber-panel rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#00F0FF]" />
              <span>Remote AdMob &amp; Credits Configuration</span>
            </h2>
            <span className="text-[11px] font-mono text-[#94A3B8]">
              Last updated by {draftConfig.updatedBy}
            </span>
          </div>

          {/* Toggle switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[
              { key: 'enabled', label: 'Master Ads Enabled' },
              { key: 'testMode', label: 'Google Test Ad Mode' },
              { key: 'bannerHomeEnabled', label: 'Home Screen Banner' },
              { key: 'bannerChatEnabled', label: 'AI Chat Banner' },
              { key: 'interstitialImageEnabled', label: 'Post-Image Interstitial' },
              { key: 'interstitialVideoEnabled', label: 'Post-Video Interstitial' },
              { key: 'appOpenEnabled', label: 'App Open Ad (4h Cap)' },
              { key: 'rewardedEnabled', label: 'Rewarded Video Credits' },
              { key: 'childDirected', label: 'Child-Directed (COPPA)' },
              { key: 'underAgeOfConsent', label: 'Under Age Consent (TFUA)' },
              { key: 'maintenanceMode', label: 'Maintenance Mode Gate' },
            ].map((item) => {
              const k = item.key as keyof RemoteAdConfig;
              const checked = Boolean(draftConfig[k]);
              return (
                <label
                  key={item.key}
                  className={`flex items-center justify-between gap-2 p-3 rounded-xl border cursor-pointer transition-colors ${
                    checked
                      ? k === 'maintenanceMode'
                        ? 'bg-[#FF2A5F]/12 border-[#FF2A5F]/45 text-[#FDA4AF]'
                        : 'bg-[#00F0FF]/10 border-[#00F0FF]/35 text-[#F8FAFC]'
                      : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8]'
                  }`}
                >
                  <span className="font-medium">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setDraftConfig((prev) => ({ ...prev, [k]: e.target.checked }))
                    }
                    className="accent-[#00F0FF] w-4 h-4"
                  />
                </label>
              );
            })}
          </div>

          {/* Numeric Limits & Compliance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-[#94A3B8]">Daily Free Credits</span>
              <input
                type="number"
                min={1}
                max={100}
                value={draftConfig.dailyFreeCredits}
                onChange={(e) =>
                  setDraftConfig((p) => ({ ...p, dailyFreeCredits: Number(e.target.value) || 1 }))
                }
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 font-mono text-[#F8FAFC]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-[#94A3B8]">Credits / Rewarded Ad</span>
              <input
                type="number"
                min={1}
                max={50}
                value={draftConfig.rewardedAdCredits}
                onChange={(e) =>
                  setDraftConfig((p) => ({ ...p, rewardedAdCredits: Number(e.target.value) || 1 }))
                }
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 font-mono text-[#F8FAFC]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-[#94A3B8]">Daily Reward Cap</span>
              <input
                type="number"
                min={0}
                max={30}
                value={draftConfig.dailyRewardLimit}
                onChange={(e) =>
                  setDraftConfig((p) => ({ ...p, dailyRewardLimit: Number(e.target.value) || 0 }))
                }
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 font-mono text-[#F8FAFC]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-[#94A3B8]">Interstitial Cooldown (s)</span>
              <input
                type="number"
                min={15}
                max={3600}
                value={draftConfig.interstitialCooldownSec}
                onChange={(e) =>
                  setDraftConfig((p) => ({
                    ...p,
                    interstitialCooldownSec: Number(e.target.value) || 60,
                  }))
                }
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 font-mono text-[#F8FAFC]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-[#94A3B8]">Max Interstitials / Day</span>
              <input
                type="number"
                min={0}
                max={50}
                value={draftConfig.maxInterstitialsPerDay}
                onChange={(e) =>
                  setDraftConfig((p) => ({
                    ...p,
                    maxInterstitialsPerDay: Number(e.target.value) || 0,
                  }))
                }
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 font-mono text-[#F8FAFC]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-[#94A3B8]">Max Content Rating</span>
              <select
                value={draftConfig.maxAdContentRating}
                onChange={(e) =>
                  setDraftConfig((p) => ({
                    ...p,
                    maxAdContentRating: e.target.value as RemoteAdConfig['maxAdContentRating'],
                  }))
                }
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 text-[#F8FAFC]"
              >
                <option value="General">General</option>
                <option value="ParentalGuidance">Parental Guidance</option>
                <option value="Teen">Teen</option>
                <option value="MatureAudience">Mature Audience</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-[11px] text-[#94A3B8] flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#FFB800]" />
              Maintenance Banner Message (shown when Maintenance Mode is ON)
            </span>
            <input
              type="text"
              maxLength={300}
              value={draftConfig.maintenanceMessage}
              onChange={(e) =>
                setDraftConfig((p) => ({ ...p, maintenanceMessage: e.target.value }))
              }
              className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 text-[#F8FAFC]"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-50 text-[#05050A] text-xs font-bold cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{saving ? 'Saving...' : 'Save Remote Configuration'}</span>
            </button>
          </div>
        </form>

        {/* Ad Unit Diagnostics & Production Go-Live Checklist */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <section className="cyber-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#00F0FF]" />
              <span>Active Ad Unit Diagnostics</span>
            </h2>
            <div className="space-y-2 font-mono text-[11px]">
              {[
                { label: 'Banner Unit', value: analytics?.adUnits.banner || '—' },
                { label: 'Interstitial Unit', value: analytics?.adUnits.interstitial || '—' },
                { label: 'Rewarded Video Unit', value: analytics?.adUnits.rewarded || '—' },
                { label: 'App Open Unit', value: analytics?.adUnits.appOpen || '—' },
                {
                  label: 'Reward SSV Callback',
                  value: `/api/monetization/admob-ssv (${ssvStrictMode ? 'STRICT' : 'HYBRID'})`,
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="p-2.5 rounded-xl bg-[#05050A] border border-white/[0.06] flex items-center justify-between gap-2"
                >
                  <span className="text-[#94A3B8]">{row.label}</span>
                  <span className="text-[#F8FAFC] truncate max-w-[260px]">{row.value}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="cyber-panel rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#00FF88]" />
              <span>Production Revenue Go-Live Checklist</span>
            </h2>
            <ul className="space-y-2 text-[#CBD5E1]">
              <li className="flex items-start gap-2">
                <span className="font-mono text-[#00F0FF]">1.</span>
                <span>
                  Create your Android app &amp; 4 ad units (Banner, Interstitial, Rewarded, App Open)
                  in the official Google AdMob Console.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-[#00F0FF]">2.</span>
                <span>
                  Add <code className="text-[#00F0FF]">ADMOB_ANDROID_APP_ID</code> plus your 4{' '}
                  <code className="text-[#00F0FF]">ADMOB_ANDROID_*_UNIT_ID</code> environment
                  variables and GitHub Actions signing secrets.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-[#00F0FF]">3.</span>
                <span>
                  Configure your GDPR/privacy consent message under AdMob Privacy &amp; Messaging
                  and set the Rewarded SSV URL to{' '}
                  <code className="text-[#00F0FF]">/api/monetization/admob-ssv</code>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono text-[#00F0FF]">4.</span>
                <span>
                  Publish your signed APK on Google Play and link it in AdMob, then turn off{' '}
                  <strong>Google Test Ad Mode</strong> above.
                </span>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
