import fs from 'node:fs';
import path from 'node:path';

/**
 * Copies FURQUAN AI's native Kotlin plugin & Android 16 service files from
 * `android-native/` into Capacitor's generated `android/` directory and patches
 * AndroidManifest.xml, strings.xml, Gradle Kotlin plugin, and MainActivity.
 */
export function wireAndroidNative(rootDir = process.cwd()) {
  const srcNative = path.join(rootDir, 'android-native', 'app', 'src', 'main');
  const destAndroid = path.join(rootDir, 'android');
  const destMain = path.join(destAndroid, 'app', 'src', 'main');

  if (!fs.existsSync(destMain)) {
    throw new Error(`Capacitor Android folder not found at ${destMain}. Run "npx cap add android" first.`);
  }

  // 1. Copy Kotlin sources & XML resources
  const kotlinSrcDir = path.join(srcNative, 'java', 'com', 'furquan', 'ai');
  const kotlinDestDir = path.join(destMain, 'java', 'com', 'furquan', 'ai');
  fs.mkdirSync(kotlinDestDir, { recursive: true });
  for (const file of fs.readdirSync(kotlinSrcDir)) {
    if (file.endsWith('.kt') || file.endsWith('.java')) {
      fs.copyFileSync(path.join(kotlinSrcDir, file), path.join(kotlinDestDir, file));
    }
  }

  const xmlSrcDir = path.join(srcNative, 'res', 'xml');
  const xmlDestDir = path.join(destMain, 'res', 'xml');
  fs.mkdirSync(xmlDestDir, { recursive: true });
  for (const file of fs.readdirSync(xmlSrcDir)) {
    fs.copyFileSync(path.join(xmlSrcDir, file), path.join(xmlDestDir, file));
  }

  // 2. Ensure accessibility description string exists in strings.xml
  const stringsPath = path.join(destMain, 'res', 'values', 'strings.xml');
  if (fs.existsSync(stringsPath)) {
    let stringsXml = fs.readFileSync(stringsPath, 'utf8');
    if (!stringsXml.includes('furquan_accessibility_desc')) {
      stringsXml = stringsXml.replace(
        '</resources>',
        '    <string name="furquan_accessibility_desc">Explicit user-triggered navigation and active app context helper for FURQUAN AI (no keylogging or password capture).</string>\n</resources>'
      );
      fs.writeFileSync(stringsPath, stringsXml);
    }
  }

  // 3. Patch AndroidManifest.xml with runtime permissions, AdMob App ID, queries & opt-in services
  const GOOGLE_TEST_ADMOB_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
  const rawAppId = (process.env.ADMOB_ANDROID_APP_ID || '').trim();
  const admobAppId = /^ca-app-pub-\d+~\d+$/.test(rawAppId) ? rawAppId : GOOGLE_TEST_ADMOB_APP_ID;

  const manifestPath = path.join(destMain, 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    let manifest = fs.readFileSync(manifestPath, 'utf8');
    const permissionsToAdd = [
      '<uses-permission android:name="android.permission.INTERNET" />',
      '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
      '<uses-permission android:name="com.google.android.gms.permission.AD_ID" />',
      '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
      '<uses-permission android:name="android.permission.CAMERA" />',
      '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
      '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
      '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
    ];
    for (const permTag of permissionsToAdd) {
      const permName = permTag.match(/android:name="([^"]+)"/)?.[1];
      if (permName && !manifest.includes(permName)) {
        manifest = manifest.replace(
          '<application',
          `    ${permTag}\n\n    <application`
        );
      }
    }

    if (!manifest.includes('<queries>')) {
      manifest = manifest.replace(
        '<application',
        `    <queries>\n        <package android:name="com.google.android.youtube" />\n        <package android:name="com.whatsapp" />\n        <package android:name="com.android.chrome" />\n        <package android:name="com.google.android.apps.photos" />\n        <package android:name="com.google.android.gm" />\n        <package android:name="com.google.android.apps.maps" />\n    </queries>\n\n    <application`
      );
    }

    const admobMetaTag = `<meta-data\n            android:name="com.google.android.gms.ads.APPLICATION_ID"\n            android:value="${admobAppId}" />`;
    if (manifest.includes('com.google.android.gms.ads.APPLICATION_ID')) {
      manifest = manifest.replace(
        /<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"\s+android:value="[^"]*"\s*\/>/m,
        admobMetaTag
      );
    } else {
      manifest = manifest.replace('</application>', `        ${admobMetaTag}\n    </application>`);
    }

    if (!manifest.includes('FurquanAccessibilityService')) {
      const servicesBlock = `
        <service
            android:name=".FurquanAccessibilityService"
            android:exported="false"
            android:label="FURQUAN AI Control Helper"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/furquan_accessibility_config" />
        </service>

        <service
            android:name=".FurquanNotificationService"
            android:exported="false"
            android:label="FURQUAN AI Notification Bridge"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>
`;
      manifest = manifest.replace('</application>', `${servicesBlock}\n    </application>`);
    }
    fs.writeFileSync(manifestPath, manifest);
  }

  // 4. Enable Kotlin Android plugin if app/build.gradle doesn't already include it
  const rootGradlePath = path.join(destAndroid, 'build.gradle');
  if (fs.existsSync(rootGradlePath)) {
    let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
    if (!rootGradle.includes('kotlin-gradle-plugin')) {
      rootGradle = rootGradle.replace(
        'dependencies {',
        `dependencies {\n        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:2.0.21"`
      );
      fs.writeFileSync(rootGradlePath, rootGradle);
    }
  }

  const appGradlePath = path.join(destAndroid, 'app', 'build.gradle');
  if (fs.existsSync(appGradlePath)) {
    let appGradle = fs.readFileSync(appGradlePath, 'utf8');
    if (!appGradle.includes('kotlin-android') && !appGradle.includes('org.jetbrains.kotlin.android')) {
      appGradle = appGradle.replace(
        "apply plugin: 'com.android.application'",
        "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'"
      );
      fs.writeFileSync(appGradlePath, appGradle);
    }
  }

  // 5. Register FurquanControlPlugin in MainActivity.java or MainActivity.kt
  const mainActJava = path.join(kotlinDestDir, 'MainActivity.java');
  if (fs.existsSync(mainActJava)) {
    let javaSrc = fs.readFileSync(mainActJava, 'utf8');
    if (!javaSrc.includes('FurquanControlPlugin')) {
      if (javaSrc.includes('public class MainActivity extends BridgeActivity {}')) {
        javaSrc = javaSrc.replace(
          'public class MainActivity extends BridgeActivity {}',
          `import android.os.Bundle;\n\npublic class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(FurquanControlPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n}`
        );
      } else if (javaSrc.includes('super.onCreate(')) {
        javaSrc = javaSrc.replace(
          'super.onCreate(',
          'registerPlugin(FurquanControlPlugin.class);\n        super.onCreate('
        );
      }
      fs.writeFileSync(mainActJava, javaSrc);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  wireAndroidNative(process.cwd());
  console.log('Wired FURQUAN AI native Kotlin plugin into Capacitor android/ directory.');
}
