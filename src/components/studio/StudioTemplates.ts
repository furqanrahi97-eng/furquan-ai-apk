import type { DevFile } from '../../types/os';

export interface StudioTemplate {
  id: string;
  label: string;
  target: 'web' | 'react' | 'android' | 'capacitor';
  prompt: string;
  files?: DevFile[];
}

export const ANDROID_COMPOSE_FILES: DevFile[] = [
  {
    path: 'settings.gradle.kts',
    language: 'kotlin',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "FurquanFocusApp"
include(":app")`,
  },
  {
    path: 'app/build.gradle.kts',
    language: 'kotlin',
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.furquan.focusapp"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.furquan.focusapp"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
}`,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    language: 'xml',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:allowBackup="true"
        android:label="Furquan Focus"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`,
  },
  {
    path: 'app/src/main/java/com/furquan/focusapp/MainActivity.kt',
    language: 'kotlin',
    content: `package com.furquan.focusapp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            FocusTimerScreen()
        }
    }
}

@Composable
fun FocusTimerScreen() {
    var secondsLeft by remember { mutableIntStateOf(25 * 60) }
    var running by remember { mutableStateOf(false) }

    LaunchedEffect(running) {
        while (running && secondsLeft > 0) {
            delay(1000L)
            secondsLeft -= 1
        }
        if (secondsLeft == 0) running = false
    }

    val mins = (secondsLeft / 60).toString().padStart(2, '0')
    val secs = (secondsLeft % 60).toString().padStart(2, '0')

    Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF05050A)) {
        Column(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("FURQUAN FOCUS", color = Color(0xFF00F0FF), fontSize = 14.sp, fontWeight = FontWeight.Bold)
            Spacer(modifier = Modifier.height(16.dp))
            Text("$mins:$secs", color = Color.White, fontSize = 56.sp, fontWeight = FontWeight.Bold)
            Spacer(modifier = Modifier.height(24.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = { running = !running }) {
                    Text(if (running) "Pause" else "Start Sprint")
                }
                OutlinedButton(onClick = { running = false; secondsLeft = 25 * 60 }) {
                    Text("Reset")
                }
            }
        }
    }
}`,
  },
];

export const CAPACITOR_TEMPLATE_FILES: DevFile[] = [
  {
    path: 'capacitor.config.json',
    language: 'json',
    content: JSON.stringify(
      {
        appId: 'com.furquan.starter',
        appName: 'Furquan Starter',
        webDir: 'dist',
        bundledWebRuntime: false,
      },
      null,
      2
    ),
  },
  {
    path: 'index.html',
    language: 'html',
    content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Capacitor Mobile App</title>
</head>
<body>
  <main class="shell">
    <p class="kicker">CAPACITOR ANDROID READY</p>
    <h1>Mobile Companion</h1>
    <p class="sub">Edit HTML/CSS/JS here and export ZIP with GitHub Actions APK workflow.</p>
    <button id="pingBtn">Run Native Check</button>
    <p id="statusText"></p>
  </main>
</body>
</html>`,
  },
  {
    path: 'styles.css',
    language: 'css',
    content: `body { margin:0; font-family: system-ui, sans-serif; background:#05050A; color:#F8FAFC; padding:24px; }
.shell { max-width:440px; margin:24px auto; background:#0D1117; border:1px solid rgba(0,240,255,.25); border-radius:16px; padding:24px; }
.kicker { font-size:11px; color:#00F0FF; letter-spacing:.08em; }
.sub { color:#94A3B8; font-size:14px; line-height:1.5; }
button { margin-top:16px; background:#00F0FF; color:#05050A; border:none; border-radius:10px; padding:10px 16px; font-weight:700; cursor:pointer; }`,
  },
  {
    path: 'app.js',
    language: 'javascript',
    content: `const btn = document.getElementById('pingBtn');
const statusEl = document.getElementById('statusText');
btn?.addEventListener('click', () => {
  statusEl.textContent = 'WebView bridge ready · ' + new Date().toLocaleTimeString();
});`,
  },
];

export const CODING_PROMPT_PRESETS: StudioTemplate[] = [
  {
    id: 'quiz',
    label: 'Quiz App',
    target: 'web',
    prompt: 'Make an interactive timed quiz application with score tracking, category filter, and instant explanations.',
  },
  {
    id: 'ecommerce',
    label: 'E-Commerce Store',
    target: 'web',
    prompt: 'Build a sleek responsive tech gear e-commerce store with cart drawer, quantity controls, and checkout summary.',
  },
  {
    id: 'portfolio',
    label: 'Portfolio Site',
    target: 'web',
    prompt: 'Create a clean creative developer portfolio website with case studies, interactive filter, and contact form.',
  },
  {
    id: 'auth',
    label: 'Login & Dashboard',
    target: 'react',
    prompt: 'Build a responsive login form with validation and an authenticated metrics dashboard.',
  },
  {
    id: 'android-compose',
    label: 'Android Compose App',
    target: 'android',
    prompt: 'Create a native Kotlin Jetpack Compose habit & expense tracker targeting Android 16 with Material 3 dark UI.',
  },
  {
    id: 'capacitor-app',
    label: 'Capacitor Android Template',
    target: 'capacitor',
    prompt: 'Create a mobile-first Capacitor web + Android bridge checklist app.',
    files: CAPACITOR_TEMPLATE_FILES,
  },
];

export const ANDROID_PERMISSIONS = [
  { id: 'android.permission.INTERNET', label: 'INTERNET' },
  { id: 'android.permission.CAMERA', label: 'CAMERA' },
  { id: 'android.permission.RECORD_AUDIO', label: 'RECORD_AUDIO' },
  { id: 'android.permission.POST_NOTIFICATIONS', label: 'POST_NOTIFICATIONS' },
  { id: 'android.permission.ACCESS_FINE_LOCATION', label: 'FINE_LOCATION' },
  { id: 'android.permission.READ_MEDIA_IMAGES', label: 'READ_MEDIA_IMAGES' },
];

export const GENERATED_ANDROID_WORKFLOW = `name: Build Android Debug APK
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: write
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'
      - uses: gradle/actions/setup-gradle@v4
      - name: Build Debug APK
        run: ./gradlew :app:assembleDebug --no-daemon
      - uses: actions/upload-artifact@v4
        with:
          name: app-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
`;
