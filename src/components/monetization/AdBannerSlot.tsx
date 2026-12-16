import React, { useEffect } from 'react';
import { Coins, ShieldCheck, Smartphone } from 'lucide-react';
import { admobService } from '../../services/admobService';
import { useOSStore } from '../../store/useOSStore';

interface AdBannerSlotProps {
  placement: 'home' | 'chat';
}

export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({ placement }) => {
  const monetizationConfig = useOSStore((s) => s.monetizationConfig);
  const adUnits = useOSStore((s) => s.adUnits);
  const creditStatus = useOSStore((s) => s.creditStatus);
  const setCreditsModalOpen = useOSStore((s) => s.setCreditsModalOpen);

  const placementEnabled =
    monetizationConfig.enabled &&
    !monetizationConfig.maintenanceMode &&
    (placement === 'home'
      ? monetizationConfig.bannerHomeEnabled
      : monetizationConfig.bannerChatEnabled);

  const isNative = admobService.isNativePlatform();

  useEffect(() => {
    if (!isNative) return;
    if (placementEnabled) {
      void admobService.showBanner(placement, monetizationConfig, adUnits);
    } else {
      void admobService.hideBanner();
    }
    return () => {
      void admobService.hideBanner();
    };
  }, [isNative, placement, placementEnabled, monetizationConfig, adUnits]);

  if (!placementEnabled) return null;

  // On Android APK, native AdMob overlays an adaptive banner cleanly above bottom tabs;
  // reserve a compact spacer so scroll content is never covered.
  if (isNative) {
    return <div className="h-[60px] w-full shrink-0" aria-hidden="true" />;
  }

  // On desktop/browser preview, display a transparent non-intrusive status strip (no fake ads).
  return (
    <div className="w-full rounded-xl bg-[#05050A]/85 border border-white/[0.07] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
      <div className="flex items-center gap-2 min-w-0">
        <Smartphone className="w-3.5 h-3.5 text-[#0088FF] shrink-0" />
        <span className="truncate">
          Google AdMob Adaptive Banner ({placement === 'home' ? 'Home' : 'AI Chat'}) ·{' '}
          <span className="font-mono text-[#CBD5E1]">
            {adUnits.usingTestUnits ? 'Official Test Unit' : 'Production Unit'}
          </span>{' '}
          renders inside Android APK
        </span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="inline-flex items-center gap-1 text-[#00FF88] font-mono">
          <ShieldCheck className="w-3 h-3" />
          No Fake Ads
        </span>
        <button
          type="button"
          onClick={() => setCreditsModalOpen(true)}
          className="inline-flex items-center gap-1 text-[#00F0FF] hover:underline font-medium cursor-pointer"
        >
          <Coins className="w-3 h-3" />
          <span>{creditStatus.totalAvailable} Free Credits</span>
        </button>
      </div>
    </div>
  );
};
