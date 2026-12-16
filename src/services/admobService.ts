import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  AdMob,
  AppOpenAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
  InterstitialAdPluginEvents,
  MaxAdContentRating,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';
import type { AdUnitConfig, RemoteAdConfig } from '../types/os';
import { apiClient } from './apiClient';
import { auth } from '../firebase';
import { recordAdTelemetryToFirestore } from './cloudSync';

const GOOGLE_TEST_UNITS: AdUnitConfig = {
  usingTestUnits: true,
  productionConfigured: false,
  appIdConfigured: false,
  banner: 'ca-app-pub-3940256099942544/6300978111',
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  appOpen: 'ca-app-pub-3940256099942544/9257395921',
};

const INTERSTITIAL_DAILY_KEY = 'furquan_admob_interstitial_daily_v1';
const APP_OPEN_LAST_KEY = 'furquan_admob_app_open_ts_v1';

class AdMobManager {
  private initialized = false;
  private initPromise: Promise<boolean> | null = null;
  private canRequestAds = true;
  private privacyOptionsRequired = false;
  private bannerVisible = false;
  private lastInterstitialAt = 0;
  private aiBusyCount = 0;

  isNativeAndroid(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  }

  isNativePlatform(): boolean {
    return Capacitor.isNativePlatform();
  }

  setAiBusy(busy: boolean): void {
    this.aiBusyCount = Math.max(0, this.aiBusyCount + (busy ? 1 : -1));
  }

  isAiBusy(): boolean {
    return this.aiBusyCount > 0;
  }

  getPrivacyStatus(): { canRequestAds: boolean; privacyOptionsRequired: boolean } {
    return {
      canRequestAds: this.canRequestAds,
      privacyOptionsRequired: this.privacyOptionsRequired,
    };
  }

  private mapContentRating(rating: RemoteAdConfig['maxAdContentRating']): MaxAdContentRating {
    switch (rating) {
      case 'General':
        return MaxAdContentRating.General;
      case 'ParentalGuidance':
        return MaxAdContentRating.ParentalGuidance;
      case 'MatureAudience':
        return MaxAdContentRating.MatureAudience;
      case 'Teen':
      default:
        return MaxAdContentRating.Teen;
    }
  }

  async ensureInitialized(config: RemoteAdConfig): Promise<boolean> {
    if (!config.enabled || !this.isNativePlatform()) return false;
    if (this.initialized) return this.canRequestAds;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        // 1. Official Google UMP Consent flow before requesting ads (GDPR/EEA compliance)
        const consentInfo = await AdMob.requestConsentInfo({
          tagForUnderAgeOfConsent: config.underAgeOfConsent,
        });
        this.canRequestAds = consentInfo.canRequestAds;
        this.privacyOptionsRequired =
          String(consentInfo.privacyOptionsRequirementStatus) === 'REQUIRED';

        if (!consentInfo.canRequestAds && consentInfo.isConsentFormAvailable) {
          const updated = await AdMob.showConsentForm();
          this.canRequestAds = updated.canRequestAds;
          this.privacyOptionsRequired =
            String(updated.privacyOptionsRequirementStatus) === 'REQUIRED';
        }

        // 2. Initialize official Google Mobile Ads SDK
        await AdMob.initialize({
          initializeForTesting: config.testMode,
          tagForChildDirectedTreatment: config.childDirected,
          tagForUnderAgeOfConsent: config.underAgeOfConsent,
          maxAdContentRating: this.mapContentRating(config.maxAdContentRating),
        });

        this.initialized = true;
        return this.canRequestAds;
      } catch {
        // Never crash app if consent/network fails offline
        this.initialized = false;
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  async openPrivacyOptions(): Promise<{ ok: boolean; message: string }> {
    if (!this.isNativePlatform()) {
      return {
        ok: false,
        message: 'Google UMP Privacy Options form is available inside the Android APK build.',
      };
    }
    try {
      await AdMob.showPrivacyOptionsForm();
      const updated = await AdMob.requestConsentInfo();
      this.canRequestAds = updated.canRequestAds;
      return { ok: true, message: 'Ad privacy preferences updated.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Privacy form unavailable for this region.',
      };
    }
  }

  private async logTelemetry(
    eventType: 'banner_impression' | 'interstitial_impression' | 'app_open_impression',
    placement: string
  ) {
    void apiClient.recordAdTelemetry(eventType, placement);
    const uid = auth.currentUser?.uid;
    if (uid && auth.currentUser?.emailVerified) {
      void recordAdTelemetryToFirestore(uid, eventType, placement).catch(() => {});
    }
  }

  async showBanner(
    placement: 'home' | 'chat',
    config: RemoteAdConfig,
    adUnits?: AdUnitConfig
  ): Promise<void> {
    const placementEnabled =
      placement === 'home' ? config.bannerHomeEnabled : config.bannerChatEnabled;
    if (!config.enabled || !placementEnabled || !this.isNativePlatform()) {
      await this.hideBanner();
      return;
    }

    const ready = await this.ensureInitialized(config);
    if (!ready) return;

    const unitId = (adUnits ?? GOOGLE_TEST_UNITS).banner;
    try {
      await AdMob.showBanner({
        adId: unitId,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 68, // Keep above bottom mobile navigation bar without blocking inputs
        isTesting: config.testMode,
        npa: !this.canRequestAds,
      });
      if (!this.bannerVisible) {
        this.bannerVisible = true;
        void this.logTelemetry('banner_impression', placement);
      }
    } catch {
      // Fail silently on network/fill errors
    }
  }

  async hideBanner(): Promise<void> {
    if (!this.isNativePlatform() || !this.bannerVisible) return;
    try {
      await AdMob.removeBanner();
    } catch {
      // ignore
    } finally {
      this.bannerVisible = false;
    }
  }

  private getTodayInterstitialCount(): number {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const raw = window.localStorage.getItem(INTERSTITIAL_DAILY_KEY);
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as { dateKey?: string; count?: number };
      return parsed.dateKey === today ? Number(parsed.count || 0) : 0;
    } catch {
      return 0;
    }
  }

  private incrementTodayInterstitialCount(): void {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const count = this.getTodayInterstitialCount() + 1;
      window.localStorage.setItem(INTERSTITIAL_DAILY_KEY, JSON.stringify({ dateKey: today, count }));
    } catch {
      // ignore
    }
  }

  async maybeShowPostTaskInterstitial(
    placement: 'image' | 'video',
    config: RemoteAdConfig,
    adUnits?: AdUnitConfig
  ): Promise<boolean> {
    if (!config.enabled || !this.isNativePlatform()) return false;
    if (this.isAiBusy()) return false; // Never interrupt active AI work

    const enabledForPlacement =
      placement === 'image' ? config.interstitialImageEnabled : config.interstitialVideoEnabled;
    if (!enabledForPlacement) return false;

    const now = Date.now();
    if (now - this.lastInterstitialAt < config.interstitialCooldownSec * 1000) return false;
    if (this.getTodayInterstitialCount() >= config.maxInterstitialsPerDay) return false;

    const ready = await this.ensureInitialized(config);
    if (!ready) return false;

    const unitId = (adUnits ?? GOOGLE_TEST_UNITS).interstitial;
    let impressionListener: PluginListenerHandle | null = null;
    try {
      impressionListener = await AdMob.addListener(
        InterstitialAdPluginEvents.Showed,
        () => {
          void this.logTelemetry('interstitial_impression', placement);
        }
      );
      await AdMob.prepareInterstitial({
        adId: unitId,
        isTesting: config.testMode,
        npa: !this.canRequestAds,
      });
      await AdMob.showInterstitial();
      this.lastInterstitialAt = Date.now();
      this.incrementTodayInterstitialCount();
      return true;
    } catch {
      return false;
    } finally {
      await impressionListener?.remove().catch(() => {});
    }
  }

  async maybeShowAppOpenAd(config: RemoteAdConfig, adUnits?: AdUnitConfig): Promise<boolean> {
    if (!config.enabled || !config.appOpenEnabled || !this.isNativePlatform()) return false;
    if (config.maintenanceMode || this.isAiBusy()) return false;

    // Rate-limit App Open ads to at most once every 4 hours so startup stays non-intrusive
    try {
      const lastTs = Number(window.localStorage.getItem(APP_OPEN_LAST_KEY) || 0);
      if (Date.now() - lastTs < 4 * 60 * 60 * 1000) return false;
    } catch {
      // ignore
    }

    const ready = await this.ensureInitialized(config);
    if (!ready) return false;

    const unitId = (adUnits ?? GOOGLE_TEST_UNITS).appOpen;
    let openedListener: PluginListenerHandle | null = null;
    try {
      openedListener = await AdMob.addListener(AppOpenAdPluginEvents.Opened, () => {
        void this.logTelemetry('app_open_impression', 'app_launch');
      });
      await AdMob.loadAppOpen({ adId: unitId });
      const loaded = await AdMob.isAppOpenLoaded();
      if (!loaded.value) return false;
      await AdMob.showAppOpen();
      try {
        window.localStorage.setItem(APP_OPEN_LAST_KEY, String(Date.now()));
      } catch {
        // ignore
      }
      return true;
    } catch {
      return false;
    } finally {
      await openedListener?.remove().catch(() => {});
    }
  }

  /**
   * Plays an official Google AdMob Rewarded Video Ad with SSV metadata and strictly
   * grants bonus credits ONLY when RewardAdPluginEvents.Rewarded fires.
   */
  async watchRewardedAdForCredits(
    placement: string,
    config: RemoteAdConfig,
    adUnits?: AdUnitConfig
  ): Promise<{
    grantedCredits: number;
    totalAvailable: number;
    remainingRewardsToday: number;
    ssvVerified: boolean;
  }> {
    if (!config.enabled || !config.rewardedEnabled) {
      throw new Error('Rewarded ads are currently disabled by remote configuration.');
    }
    if (!this.isNativePlatform()) {
      throw new Error(
        'Real AdMob Rewarded Video Ads play inside the Android APK build. Web preview cannot simulate or grant fake ad rewards.'
      );
    }

    const ready = await this.ensureInitialized(config);
    if (!ready) {
      throw new Error('AdMob SDK is not ready yet or ad consent has not been granted.');
    }

    // 1. Obtain single-use server nonce before preparing the rewarded ad
    const session = await apiClient.createRewardSession(placement);
    const unitId = (adUnits ?? GOOGLE_TEST_UNITS).rewarded;

    let rewardEarned = false;
    let loadError: string | null = null;
    const handles: PluginListenerHandle[] = [];

    try {
      handles.push(
        await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
          rewardEarned = true;
        })
      );
      handles.push(
        await AdMob.addListener(RewardAdPluginEvents.FailedToLoad, (err) => {
          loadError = err?.message || 'Rewarded video failed to load.';
        })
      );
      handles.push(
        await AdMob.addListener(RewardAdPluginEvents.FailedToShow, (err) => {
          loadError = err?.message || 'Rewarded video failed to display.';
        })
      );

      await AdMob.prepareRewardVideoAd({
        adId: unitId,
        isTesting: config.testMode,
        npa: !this.canRequestAds,
        ssv: {
          userId: session.actorKey,
          customData: session.rewardNonce,
        },
      });

      const rewardItem = await AdMob.showRewardVideoAd();
      if (rewardItem && typeof rewardItem.amount === 'number' && rewardItem.amount > 0) {
        rewardEarned = true;
      }

      if (!rewardEarned) {
        throw new Error(
          loadError || 'Video closed before completion — credits are only granted after watching the full ad.'
        );
      }

      const claimed = await apiClient.claimRewardCredits(session.rewardNonce, true);
      const uid = auth.currentUser?.uid;
      if (uid && auth.currentUser?.emailVerified) {
        void recordAdTelemetryToFirestore(uid, 'rewarded_completed', placement).catch(() => {});
      }

      return {
        grantedCredits: claimed.grantedCredits,
        totalAvailable: claimed.totalAvailable,
        remainingRewardsToday: claimed.remainingRewardsToday,
        ssvVerified: claimed.ssvVerified,
      };
    } finally {
      for (const h of handles) {
        await h.remove().catch(() => {});
      }
    }
  }
}

export const admobService = new AdMobManager();
