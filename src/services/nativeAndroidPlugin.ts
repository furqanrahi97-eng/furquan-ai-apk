import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativePermissionStates {
  camera: string;
  microphone: string;
  notifications: string;
  accessibilityEnabled: boolean;
  notificationListenerEnabled: boolean;
  androidSdk: number;
  deviceModel: string;
  isNativeAndroid: boolean;
}

export interface NativeNotificationItem {
  packageName: string;
  title: string;
  text: string;
  timestamp: number;
}

interface FurquanControlNativePlugin {
  getPermissionStates(): Promise<Omit<NativePermissionStates, 'isNativeAndroid'>>;
  requestCorePermissions(options: { permission: 'camera' | 'microphone' | 'notifications' | 'all' }): Promise<Omit<NativePermissionStates, 'isNativeAndroid'>>;
  launchApp(options: { packageName?: string; appName?: string }): Promise<{ launched?: boolean; ok?: boolean; packageName?: string; message?: string }>;
  openSystemSettings(options: { section: 'main' | 'wifi' | 'bluetooth' | 'sound' | 'display' | 'accessibility' | 'notification_listener' | 'app_details' }): Promise<{ ok: boolean; message: string }>;
  pickDocumentSAF(options?: { mimeType?: string }): Promise<{ cancelled: boolean; uris: string[] }>;
  pickMedia(options?: { kind?: 'all' | 'image' | 'video' }): Promise<{ cancelled: boolean; uris: string[] }>;
  shareText(options: { text: string; title?: string }): Promise<{ ok: boolean; message: string }>;
  readClipboard(): Promise<{ text: string }>;
  writeClipboard(options: { text: string }): Promise<{ copied: boolean }>;
  getRecentNotifications(): Promise<{ enabled: boolean; notifications: NativeNotificationItem[] }>;
  performAccessibilityAction(options: { action: 'home' | 'back' | 'recents' | 'notifications' | 'summary' }): Promise<{ ok: boolean; activePackage: string }>;
}

const FurquanControlNative = registerPlugin<FurquanControlNativePlugin>('FurquanControl');

const WEB_APP_LINKS: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  whatsapp: 'https://wa.me/',
  gmail: 'https://mail.google.com',
  maps: 'https://maps.google.com',
  chrome: 'https://www.google.com',
};

export function isNativeAndroidRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export const nativeAndroid = {
  isNative: isNativeAndroidRuntime,

  async getPermissionStates(): Promise<NativePermissionStates> {
    if (isNativeAndroidRuntime()) {
      try {
        const res = await FurquanControlNative.getPermissionStates();
        return { ...res, isNativeAndroid: true };
      } catch {
        // Fallback to browser queries if plugin not compiled into WebView shell
      }
    }

    const queryState = async (name: PermissionName): Promise<string> => {
      try {
        if (name === ('notifications' as PermissionName) && typeof Notification !== 'undefined') {
          return Notification.permission;
        }
        if (navigator.permissions?.query) {
          const st = await navigator.permissions.query({ name });
          return st.state;
        }
      } catch {
        // Ignore unsupported query
      }
      return 'prompt';
    };

    return {
      camera: await queryState('camera' as PermissionName),
      microphone: await queryState('microphone' as PermissionName),
      notifications: await queryState('notifications' as PermissionName),
      accessibilityEnabled: false,
      notificationListenerEnabled: false,
      androidSdk: 0,
      deviceModel: typeof navigator !== 'undefined' ? navigator.platform || 'Web Browser' : 'Web',
      isNativeAndroid: false,
    };
  },

  async requestPermission(permission: 'camera' | 'microphone' | 'notifications' | 'all'): Promise<NativePermissionStates> {
    if (isNativeAndroidRuntime()) {
      try {
        const res = await FurquanControlNative.requestCorePermissions({ permission });
        return { ...res, isNativeAndroid: true };
      } catch {
        // Fallback below
      }
    }
    if ((permission === 'camera' || permission === 'all') && navigator.mediaDevices?.getUserMedia) {
      const s = await navigator.mediaDevices.getUserMedia({ video: true }).catch(() => null);
      s?.getTracks().forEach((t) => t.stop());
    }
    if ((permission === 'microphone' || permission === 'all') && navigator.mediaDevices?.getUserMedia) {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
      s?.getTracks().forEach((t) => t.stop());
    }
    if ((permission === 'notifications' || permission === 'all') && typeof Notification !== 'undefined') {
      await Notification.requestPermission().catch(() => {});
    }
    return this.getPermissionStates();
  },

  async launchApp(appNameOrPackage: string): Promise<{ ok: boolean; via: 'android_native' | 'web_fallback'; message: string }> {
    const clean = appNameOrPackage.trim();
    const isPackage = clean.includes('.');
    if (isNativeAndroidRuntime()) {
      try {
        await FurquanControlNative.launchApp(
          isPackage ? { packageName: clean } : { appName: clean }
        );
        return {
          ok: true,
          via: 'android_native',
          message: `Launched ${clean} via Android PackageManager.`,
        };
      } catch (err) {
        return {
          ok: false,
          via: 'android_native',
          message: err instanceof Error ? err.message : `Unable to launch ${clean}.`,
        };
      }
    }

    const link = WEB_APP_LINKS[clean.toLowerCase()];
    if (link && typeof window !== 'undefined') {
      window.open(link, '_blank', 'noopener,noreferrer');
      return {
        ok: true,
        via: 'web_fallback',
        message: `Opened ${clean} web app in a new tab (install APK for native app launch).`,
      };
    }

    return {
      ok: false,
      via: 'web_fallback',
      message: `Native app launch for "${clean}" requires the installed Android APK.`,
    };
  },

  async openSystemSettings(
    section: 'main' | 'wifi' | 'bluetooth' | 'sound' | 'display' | 'accessibility' | 'notification_listener' | 'app_details'
  ): Promise<{ ok: boolean; message: string }> {
    if (isNativeAndroidRuntime()) {
      try {
        const res = await FurquanControlNative.openSystemSettings({ section });
        return { ok: res.ok, message: res.message };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to open Android settings.',
        };
      }
    }
    return {
      ok: false,
      message: `Android System Settings ("${section}") opens directly on Android devices via the APK.`,
    };
  },

  async shareText(text: string, title = 'FURQUAN AI'): Promise<{ ok: boolean; message: string }> {
    if (isNativeAndroidRuntime()) {
      try {
        const res = await FurquanControlNative.shareText({ text, title });
        return { ok: res.ok, message: res.message };
      } catch {
        // Fallback to Web Share
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text });
        return { ok: true, message: 'Shared via system Share Sheet.' };
      } catch {
        return { ok: false, message: 'Share cancelled.' };
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text).catch(() => {});
      return { ok: true, message: 'Copied to clipboard (Share Sheet unavailable in browser).' };
    }
    return { ok: false, message: 'Share unavailable.' };
  },

  async readClipboard(): Promise<string> {
    if (isNativeAndroidRuntime()) {
      try {
        const res = await FurquanControlNative.readClipboard();
        return res.text;
      } catch {
        // Fallback below
      }
    }
    return navigator.clipboard?.readText().catch(() => '') ?? '';
  },

  async writeClipboard(text: string): Promise<boolean> {
    if (isNativeAndroidRuntime()) {
      try {
        const res = await FurquanControlNative.writeClipboard({ text });
        return res.copied;
      } catch {
        // Fallback below
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  },

  async getRecentNotifications(): Promise<{ enabled: boolean; notifications: NativeNotificationItem[] }> {
    if (isNativeAndroidRuntime()) {
      try {
        return await FurquanControlNative.getRecentNotifications();
      } catch {
        return { enabled: false, notifications: [] };
      }
    }
    return { enabled: false, notifications: [] };
  },

  async performAccessibilityAction(
    action: 'home' | 'back' | 'recents' | 'notifications' | 'summary'
  ): Promise<{ ok: boolean; activePackage: string }> {
    if (isNativeAndroidRuntime()) {
      return FurquanControlNative.performAccessibilityAction({ action });
    }
    throw new Error('Accessibility actions require the Android APK with explicit user activation.');
  },
};
