import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Film,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { admobService } from '../../services/admobService';
import { useOSStore } from '../../store/useOSStore';

export const CreditsRewardModal: React.FC = () => {
  const {
    creditsModalOpen,
    setCreditsModalOpen,
    creditStatus,
    monetizationConfig,
    adUnits,
    rewardLoading,
    monetizationError,
    watchRewardedAd,
  } = useOSStore();

  const [rewardFeedback, setRewardFeedback] = useState<string | null>(null);
  const [privacyFeedback, setPrivacyFeedback] = useState<string | null>(null);

  if (!creditsModalOpen) return null;

  const isNative = admobService.isNativePlatform();
  const canWatch =
    monetizationConfig.enabled &&
    monetizationConfig.rewardedEnabled &&
    creditStatus.remainingRewardsToday > 0;

  const handleWatchRewarded = async () => {
    setRewardFeedback(null);
    try {
      const res = await watchRewardedAd('credits_modal');
      setRewardFeedback(
        `Verified completion! +${res.grantedCredits} bonus credits added (${res.totalAvailable} total available).`
      );
    } catch {
      // error already captured in monetizationError store state
    }
  };

  const handlePrivacyOptions = async () => {
    const res = await admobService.openPrivacyOptions();
    setPrivacyFeedback(res.message);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={() => setCreditsModalOpen(false)}
    >
      <div
        className="w-full max-w-md rounded-2xl cyber-glass border border-[#00F0FF]/30 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 flex items-center justify-center">
              <Coins className="w-4 h-4 text-[#00F0FF]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#F8FAFC]">Daily Free Credits &amp; Rewards</h2>
              <p className="text-[11px] text-[#94A3B8]">
                100% Free AI · Ad-Supported · No Subscriptions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCreditsModalOpen(false)}
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer"
            aria-label="Close credits dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Credit Summary Grid */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08]">
              <div className="text-[11px] text-[#94A3B8]">Total Available</div>
              <div className="mt-1 text-xl font-bold font-mono text-[#00F0FF] tabular-nums">
                {creditStatus.totalAvailable}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08]">
              <div className="text-[11px] text-[#94A3B8]">Daily Free</div>
              <div className="mt-1 text-base font-bold font-mono text-[#F8FAFC] tabular-nums">
                {creditStatus.dailyFreeRemaining}/{creditStatus.dailyFreeLimit}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08]">
              <div className="text-[11px] text-[#94A3B8]">Bonus Earned</div>
              <div className="mt-1 text-base font-bold font-mono text-[#00FF88] tabular-nums">
                +{creditStatus.bonusCredits}
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#0088FF]/10 border border-[#0088FF]/30 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-[#93C5FD]">
              <Sparkles className="w-3.5 h-3.5 text-[#00F0FF]" />
              <span>Always Free Policy</span>
            </div>
            <p className="text-[11px] text-[#CBD5E1] leading-relaxed">
              FURQUAN AI has zero premium paywalls or forced payments. Every day you receive{' '}
              <strong className="text-white">{creditStatus.dailyFreeLimit} free AI credits</strong>{' '}
              automatically. Need extra image or video generations? Voluntarily watch a short
              Rewarded Ad to unlock{' '}
              <strong className="text-[#00FF88]">
                +{monetizationConfig.rewardedAdCredits} bonus credits
              </strong>
              .
            </p>
          </div>

          {!isNative && (
            <div className="p-3 rounded-xl bg-[#FFB800]/10 border border-[#FFB800]/30 text-[11px] text-[#FDE68A] leading-relaxed">
              You are currently viewing FURQUAN AI in a web browser. Google AdMob Rewarded Videos
              verify and play natively inside the{' '}
              <strong className="text-white">Android APK build</strong>—fake web ad rewards are
              disabled by security policy.
            </div>
          )}

          {rewardFeedback && (
            <div className="p-3 rounded-xl bg-[#00FF88]/12 border border-[#00FF88]/35 text-[11px] text-[#00FF88] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{rewardFeedback}</span>
            </div>
          )}

          {monetizationError && (
            <div className="p-3 rounded-xl bg-[#FF2A5F]/10 border border-[#FF2A5F]/35 text-[11px] text-[#FDA4AF] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF2A5F] mt-0.5" />
              <span>{monetizationError}</span>
            </div>
          )}

          {/* Rewarded Video Action */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={!canWatch || rewardLoading || !isNative}
              onClick={() => void handleWatchRewarded()}
              className="w-full py-3 px-4 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-45 text-[#05050A] font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {rewardLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Film className="w-4 h-4" />
              )}
              <span>
                {rewardLoading
                  ? 'Playing Verified Rewarded Ad...'
                  : creditStatus.remainingRewardsToday <= 0
                    ? `Daily Limit Reached (${creditStatus.dailyRewardLimit}/day)`
                    : `Watch Rewarded Ad (+${monetizationConfig.rewardedAdCredits} Credits)`}
              </span>
            </button>

            <div className="flex items-center justify-between text-[11px] text-[#94A3B8] px-1">
              <span>
                Rewards remaining today:{' '}
                <strong className="font-mono text-[#F8FAFC]">
                  {creditStatus.remainingRewardsToday}/{creditStatus.dailyRewardLimit}
                </strong>
              </span>
              <span className="font-mono text-[10px]">
                {adUnits.usingTestUnits ? 'Google Test Ad Unit' : 'AdMob Verified'}
              </span>
            </div>
          </div>

          {/* Consent & Anti-Fraud Disclosure */}
          <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00FF88]" />
              Server-verified completion callback
            </span>
            <button
              type="button"
              onClick={() => void handlePrivacyOptions()}
              className="text-[#00F0FF] hover:underline cursor-pointer"
            >
              Ad Privacy Settings
            </button>
          </div>

          {privacyFeedback && (
            <div className="text-[11px] text-[#CBD5E1] bg-white/[0.04] rounded-lg px-3 py-2">
              {privacyFeedback}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
