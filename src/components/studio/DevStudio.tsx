import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Bug,
  Download,
  FileCode2,
  FolderGit2,
  Info,
  Monitor,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
  Wrench,
  X,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import type { DevFile } from '../../types/os';

const DEFAULT_ANDROID_FILES: DevFile[] = [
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
import androidx.compose.foundation.background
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

const GENERATED_ANDROID_WORKFLOW = `name: Build Android Debug APK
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

function buildSandboxedDocument(files: DevFile[]): string {
  const htmlFile =
    files.find((f) => f.path.toLowerCase().endsWith('index.html')) ??
    files.find((f) => f.path.toLowerCase().endsWith('.html'));
  const cssFiles = files.filter((f) => f.path.toLowerCase().endsWith('.css'));
  const jsFiles = files.filter((f) => f.path.toLowerCase().endsWith('.js'));

  const errorBridgeScript = `<script>
(function(){
  function sendErr(msg){
    try { parent.postMessage({ source: 'furquan-dev-preview', type: 'error', message: String(msg) }, '*'); } catch(e){}
  }
  window.addEventListener('error', function(e){ sendErr(e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')); });
  window.addEventListener('unhandledrejection', function(e){ sendErr(e.reason && e.reason.message ? e.reason.message : String(e.reason)); });
  var origErr = console.error;
  console.error = function(){
    sendErr(Array.prototype.slice.call(arguments).join(' '));
    origErr.apply(console, arguments);
  };
})();
</script>`;

  let doc =
    htmlFile?.content ??
    '<!doctype html><html><head><meta charset="utf-8"></head><body style="background:#05050a;color:#f8fafc;font-family:sans-serif;padding:24px;"><h2>No index.html found</h2></body></html>';

  const combinedCss = cssFiles.map((f) => `/* ${f.path} */\n${f.content}`).join('\n');
  doc = doc.replace(/<link[^>]*href=["']\.\/?[^"']+\.css["'][^>]*>/gi, '');
  if (combinedCss) {
    doc = doc.includes('</head>')
      ? doc.replace('</head>', `<style>${combinedCss}</style>\n</head>`)
      : `<style>${combinedCss}</style>\n${doc}`;
  }

  doc = doc.includes('</head>')
    ? doc.replace('</head>', `${errorBridgeScript}\n</head>`)
    : `${errorBridgeScript}\n${doc}`;

  const combinedJs = jsFiles.map((f) => `// ${f.path}\n${f.content}`).join('\n');
  doc = doc.replace(/<script[^>]*src=["']\.\/?[^"']+\.js["'][^>]*><\/script>/gi, '');
  if (combinedJs) {
    doc = doc.includes('</body>')
      ? doc.replace('</body>', `<script>${combinedJs}</script>\n</body>`)
      : `${doc}\n<script>${combinedJs}</script>`;
  }

  return doc;
}

export const DevStudio: React.FC = () => {
  const {
    devProjectName,
    devFramework,
    devFiles,
    activeDevFile,
    devSavedProjects,
    devConsoleErrors,
    devPromptDraft,
    setDevProject,
    updateDevFileContent,
    setActiveDevFile,
    addDevConsoleError,
    clearDevConsoleErrors,
    setDevPromptDraft,
    addLog,
    setSubAgent,
    createAbortController,
    recordUsage,
  } = useOSStore();

  const [studioMode, setStudioMode] = useState<'web' | 'android'>('web');

  // Web Builder state
  const [prompt, setPrompt] = useState(devPromptDraft || '');
  const [targetType, setTargetType] = useState<'web' | 'react'>('web');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [generating, setGenerating] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [showGithubModal, setShowGithubModal] = useState(false);
  const [repoName, setRepoName] = useState('furquan-ai-generated-app');

  // Native Android Kotlin/Compose Builder state
  const [androidProjectName, setAndroidProjectName] = useState('FurquanFocusApp');
  const [androidPkg, setAndroidPkg] = useState('com.furquan.focusapp');
  const [androidPrompt, setAndroidPrompt] = useState('');
  const [androidFiles, setAndroidFiles] = useState<DevFile[]>(DEFAULT_ANDROID_FILES);
  const [activeAndroidFile, setActiveAndroidFile] = useState(DEFAULT_ANDROID_FILES[3].path);
  const [androidBuildNotes, setAndroidBuildNotes] = useState(
    'Open in Android Studio (AGP 8.7+ / Java 17+) or push the exported ZIP to GitHub to build an APK with GitHub Actions.'
  );
  const [androidErrorLog, setAndroidErrorLog] = useState('');
  const [showDiagnoseBox, setShowDiagnoseBox] = useState(false);

  useEffect(() => {
    if (devPromptDraft) {
      setPrompt(devPromptDraft);
      setDevPromptDraft('');
    }
  }, [devPromptDraft, setDevPromptDraft]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.source === 'furquan-dev-preview' && e.data.type === 'error') {
        const msg = String(e.data.message || 'Runtime error');
        addDevConsoleError(msg);
        addLog('error', 'PREVIEW', msg);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [addDevConsoleError, addLog]);

  const currentWebFile = devFiles.find((f) => f.path === activeDevFile) ?? devFiles[0];
  const currentAndroidFile = androidFiles.find((f) => f.path === activeAndroidFile) ?? androidFiles[0];
  const srcDoc = useMemo(() => buildSandboxedDocument(devFiles), [devFiles]);

  const handleWebGenerate = async (isSelfHeal = false) => {
    const effectivePrompt = isSelfHeal
      ? `Fix all console/runtime errors in "${devProjectName}" cleanly.`
      : prompt.trim();
    if (!effectivePrompt || generating) return;

    setGenerating(true);
    setSubAgent(
      'web_builder',
      'working',
      isSelfHeal ? 'Self-healing sandbox errors...' : `Generating: ${effectivePrompt.slice(0, 42)}`
    );
    addLog(
      'agent',
      'WEB-BUILDER',
      isSelfHeal
        ? `Auto-Debugger inspecting ${devConsoleErrors.length} error(s)...`
        : `Building ${targetType} project: "${effectivePrompt}"`
    );

    try {
      const ctrl = createAbortController();
      const res = await apiClient.generateDevProject(
        {
          prompt: effectivePrompt,
          targetType,
          existingFiles: isSelfHeal ? devFiles : undefined,
          consoleErrors: isSelfHeal ? devConsoleErrors : undefined,
        },
        ctrl.signal
      );

      if (Array.isArray(res.files) && res.files.length > 0) {
        await setDevProject(res.projectName || 'FURQUAN Generated Web App', res.framework || 'HTML5 + JS', res.files);
        setPreviewKey((k) => k + 1);
        addLog(
          'success',
          'WEB-BUILDER',
          `${isSelfHeal ? 'Self-healed' : 'Built'} "${res.projectName}" (${res.files.length} files in ${res.latencyMs}ms).`
        );
        setSubAgent('web_builder', 'done', `${res.projectName} ready`);
      }

      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: isSelfHeal ? 'Web Auto-Debugger' : 'AI Web Builder',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation failed';
      addLog('error', 'WEB-BUILDER', msg);
      setSubAgent('web_builder', 'error', msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleAndroidGenerate = async (isDiagnose = false) => {
    const effectivePrompt = isDiagnose
      ? `Diagnose and fix Gradle/Kotlin build errors for ${androidProjectName}`
      : androidPrompt.trim();
    if (!effectivePrompt || generating) return;
    if (isDiagnose && !androidErrorLog.trim()) return;

    setGenerating(true);
    setSubAgent(
      'android_dev',
      'working',
      isDiagnose ? 'Diagnosing Gradle build log...' : `Generating Kotlin app: ${effectivePrompt.slice(0, 38)}`
    );
    addLog(
      'agent',
      'ANDROID-DEV',
      isDiagnose ? 'Analyzing pasted Gradle/Kotlin error log...' : `Generating native Kotlin Compose project (${androidPkg})`
    );

    try {
      const ctrl = createAbortController();
      const res = await apiClient.generateAndroidProject(
        {
          prompt: effectivePrompt,
          packageName: androidPkg,
          existingFiles: isDiagnose ? androidFiles : undefined,
          buildErrorLog: isDiagnose ? androidErrorLog : undefined,
        },
        ctrl.signal
      );

      if (Array.isArray(res.files) && res.files.length > 0) {
        setAndroidProjectName(res.projectName || 'FurquanAndroidApp');
        setAndroidPkg(res.packageName || androidPkg);
        setAndroidFiles(res.files);
        setActiveAndroidFile(
          res.files.find((f) => f.path.endsWith('MainActivity.kt'))?.path ?? res.files[0].path
        );
        setAndroidBuildNotes(res.buildNotes || 'Ready to build in Android Studio or GitHub Actions.');
        setShowDiagnoseBox(false);
        addLog(
          'success',
          'ANDROID-DEV',
          `${isDiagnose ? 'Diagnosed & patched' : 'Generated'} "${res.projectName}" (minSdk ${res.minSdk}, targetSdk ${res.targetSdk}, ${res.files.length} files).`
        );
        setSubAgent('android_dev', 'done', `${res.projectName} Kotlin files ready`);
      }

      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: isDiagnose ? 'Android Build Debugger' : 'Android Kotlin Builder',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Android generation failed';
      addLog('error', 'ANDROID-DEV', msg);
      setSubAgent('android_dev', 'error', msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    if (studioMode === 'web') {
      devFiles.forEach((f) => zip.file(f.path, f.content));
    } else {
      androidFiles.forEach((f) => zip.file(f.path, f.content));
      zip.file('.github/workflows/build-apk.yml', GENERATED_ANDROID_WORKFLOW);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const baseName = studioMode === 'web' ? devProjectName : androidProjectName;
    a.download = `${baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'furquan-project'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    addLog(
      'success',
      'EXPORT',
      `Exported ${studioMode === 'web' ? devFiles.length : androidFiles.length + 1} files as ZIP.`
    );
  };

  const handleAddFile = () => {
    if (studioMode === 'web') {
      const idx = devFiles.length + 1;
      const newPath = `module_${idx}.js`;
      void setDevProject(devProjectName, devFramework, [
        ...devFiles,
        { path: newPath, language: 'javascript', content: `// ${newPath}\nconsole.log("${newPath} loaded");\n` },
      ]);
      setActiveDevFile(newPath);
    } else {
      const idx = androidFiles.length + 1;
      const pkgPath = androidPkg.replace(/\./g, '/');
      const newPath = `app/src/main/java/${pkgPath}/Screen${idx}.kt`;
      setAndroidFiles((prev) => [
        ...prev,
        {
          path: newPath,
          language: 'kotlin',
          content: `package ${androidPkg}\n\nimport androidx.compose.material3.Text\nimport androidx.compose.runtime.Composable\n\n@Composable\nfun Screen${idx}() {\n    Text("Screen ${idx}")\n}\n`,
        },
      ]);
      setActiveAndroidFile(newPath);
    }
  };

  const activeFile = studioMode === 'web' ? currentWebFile : currentAndroidFile;
  const lineCount = (activeFile?.content ?? '').split('\n').length;

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      {/* Mode Switch Header */}
      <div className="px-4 py-2.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 bg-[#0B0F17] shrink-0">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#05050A] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setStudioMode('web')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              studioMode === 'web'
                ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Web Builder (Live Preview)
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('android')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              studioMode === 'android'
                ? 'bg-[#00FF88]/15 text-[#00FF88]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Android App Builder (Kotlin + Compose)
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {studioMode === 'web' ? (
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleWebGenerate(true)}
              title="Auto-Debugger & Self-Healing Code"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap ${
                devConsoleErrors.length > 0
                  ? 'bg-[#FFB800]/15 border-[#FFB800]/50 text-[#FFB800]'
                  : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <Bug className="w-3.5 h-3.5" />
              <span>Auto-Fix{devConsoleErrors.length > 0 ? ` (${devConsoleErrors.length})` : ''}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowDiagnoseBox((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap ${
                showDiagnoseBox
                  ? 'bg-[#FFB800]/15 border-[#FFB800]/50 text-[#FFB800]'
                  : 'bg-[#05050A] border-white/[0.08] text-[#CBD5E1] hover:border-[#FFB800]/40'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Diagnose Build Error</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{studioMode === 'web' ? 'Export ZIP' : 'Export Android ZIP'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGithubModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#05050A] hover:bg-white/[0.06] border border-white/[0.08] text-[#CBD5E1] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </button>
        </div>
      </div>

      {/* Prompt Bar */}
      <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0D1117]/75 shrink-0 space-y-2">
        {studioMode === 'web' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleWebGenerate(false);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="flex items-center bg-[#05050A] border border-white/[0.08] rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setTargetType('web')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  targetType === 'web' ? 'bg-[#00F0FF]/20 text-[#00F0FF]' : 'text-[#94A3B8]'
                }`}
              >
                HTML/JS
              </button>
              <button
                type="button"
                onClick={() => setTargetType('react')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  targetType === 'react' ? 'bg-[#00F0FF]/20 text-[#00F0FF]' : 'text-[#94A3B8]'
                }`}
              >
                React
              </button>
            </div>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe any website or web app to generate with live preview..."
              className="flex-1 min-w-[220px] bg-[#05050A] border border-white/[0.1] rounded-xl px-3.5 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#00F0FF]"
            />
            <button
              type="submit"
              disabled={generating || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Sparkles className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
              <span>{generating ? 'Building...' : 'Generate Website'}</span>
            </button>
          </form>
        ) : (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAndroidGenerate(false);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={androidPkg}
                onChange={(e) => setAndroidPkg(e.target.value)}
                placeholder="com.furquan.myapp"
                aria-label="Android package name"
                className="w-48 bg-[#05050A] border border-white/[0.1] rounded-xl px-3 py-2 text-xs font-mono text-[#00FF88] focus:outline-none focus:border-[#00FF88]"
              />
              <input
                type="text"
                value={androidPrompt}
                onChange={(e) => setAndroidPrompt(e.target.value)}
                placeholder="Describe a native Kotlin + Jetpack Compose Android 16 app (e.g. 'Offline Expense Tracker with Material 3 charts')..."
                className="flex-1 min-w-[220px] bg-[#05050A] border border-white/[0.1] rounded-xl px-3.5 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#00FF88]"
              />
              <button
                type="submit"
                disabled={generating || !androidPrompt.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00FF88] hover:bg-[#34D399] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Sparkles className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                <span>{generating ? 'Generating Kotlin...' : 'Generate Kotlin App'}</span>
              </button>
            </form>

            {showDiagnoseBox && (
              <div className="p-3 rounded-xl bg-[#05050A] border border-[#FFB800]/40 space-y-2">
                <div className="text-xs font-semibold text-[#FFB800]">
                  Paste Gradle / Kotlin Compiler Error Log
                </div>
                <textarea
                  rows={3}
                  value={androidErrorLog}
                  onChange={(e) => setAndroidErrorLog(e.target.value)}
                  placeholder="Paste the error output from Android Studio or GitHub Actions here..."
                  className="w-full bg-[#0D1117] border border-white/[0.1] rounded-lg p-2.5 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#FFB800]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDiagnoseBox(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={generating || !androidErrorLog.trim()}
                    onClick={() => void handleAndroidGenerate(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#FFB800] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    {generating ? 'Diagnosing...' : 'Diagnose & Patch Files'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0 overflow-hidden pb-14 md:pb-0">
        {/* Left: File Tree + Code Editor */}
        <div className="flex min-h-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#05050A]">
          <div className="w-48 shrink-0 border-r border-white/[0.08] bg-[#0D1117]/60 flex flex-col">
            <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#CBD5E1] truncate">
                {studioMode === 'web' ? devProjectName : androidProjectName}
              </span>
              <button
                type="button"
                onClick={handleAddFile}
                title="Add new file"
                className="text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {(studioMode === 'web' ? devFiles : androidFiles).map((file) => {
                const isSelected = (studioMode === 'web' ? activeDevFile : activeAndroidFile) === file.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() =>
                      studioMode === 'web'
                        ? setActiveDevFile(file.path)
                        : setActiveAndroidFile(file.path)
                    }
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-mono text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                    }`}
                    title={file.path}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{file.path.split('/').pop()}</span>
                  </button>
                );
              })}
            </div>

            {studioMode === 'web' && devSavedProjects.length > 0 && (
              <div className="p-2 border-t border-white/[0.06]">
                <div className="text-[10px] font-medium text-[#64748B] mb-1">Saved Web Builds</div>
                <div className="space-y-1 max-h-24 overflow-y-auto">
                  {devSavedProjects.slice(0, 4).map((proj) => (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => {
                        void setDevProject(proj.name, proj.framework, proj.files);
                        setPreviewKey((k) => k + 1);
                      }}
                      className="w-full text-left px-2 py-1 rounded text-[11px] text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04] truncate cursor-pointer"
                    >
                      {proj.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="px-3 py-2 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
              <span className="truncate">{activeFile?.path ?? 'No file selected'}</span>
              <span className="tabular-nums shrink-0 ml-2">
                {lineCount} lines · {activeFile?.language ?? 'text'}
              </span>
            </div>

            <div className="flex-1 flex min-h-0 overflow-hidden relative">
              <div
                aria-hidden="true"
                className="w-10 shrink-0 py-3 pr-2 text-right font-mono text-[11px] leading-[1.6] text-[#475569] bg-[#05050A] select-none overflow-hidden tabular-nums"
              >
                {Array.from({ length: Math.min(lineCount, 260) }, (_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <textarea
                value={activeFile?.content ?? ''}
                onChange={(e) => {
                  if (!activeFile) return;
                  if (studioMode === 'web') {
                    updateDevFileContent(activeFile.path, e.target.value);
                  } else {
                    const nextVal = e.target.value;
                    setAndroidFiles((prev) =>
                      prev.map((f) => (f.path === activeFile.path ? { ...f, content: nextVal } : f))
                    );
                  }
                }}
                spellCheck={false}
                className="flex-1 w-full h-full bg-[#05050A] text-[#E2E8F0] font-mono text-xs leading-[1.6] p-3 resize-none focus:outline-none overflow-auto"
              />
            </div>

            {studioMode === 'web' && devConsoleErrors.length > 0 && (
              <div className="px-3 py-2 border-t border-[#FF2A5F]/30 bg-[#FF2A5F]/10 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-[#FDA4AF] truncate">
                  Runtime Error: {devConsoleErrors[devConsoleErrors.length - 1]}
                </span>
                <button
                  type="button"
                  onClick={clearDevConsoleErrors}
                  className="text-[11px] text-[#94A3B8] hover:text-white shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Live Web Preview OR Honest Native Android Build Blueprint */}
        {studioMode === 'web' ? (
          <div className="flex flex-col min-h-0 bg-[#070910]">
            <div className="px-3.5 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-medium text-[#CBD5E1]">Live Sandboxed Web Preview</span>

              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'desktop', icon: Monitor, label: 'Desktop 16:9' },
                    { id: 'tablet', icon: Tablet, label: 'Tablet' },
                    { id: 'mobile', icon: Smartphone, label: 'Mobile 9:16' },
                  ] as const
                ).map((vp) => {
                  const Icon = vp.icon;
                  return (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() => setViewport(vp.id)}
                      title={vp.label}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        viewport === vp.id
                          ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                          : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => {
                    clearDevConsoleErrors();
                    setPreviewKey((k) => k + 1);
                  }}
                  title="Reload live preview"
                  className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
              <div
                className={`h-full bg-[#05050A] rounded-xl overflow-hidden border border-white/[0.1] shadow-2xl transition-all duration-200 ${
                  viewport === 'mobile'
                    ? 'w-[375px] max-w-full'
                    : viewport === 'tablet'
                      ? 'w-[768px] max-w-full'
                      : 'w-full'
                }`}
              >
                <iframe
                  key={previewKey}
                  title="FURQUAN AI Live Preview"
                  sandbox="allow-scripts allow-forms allow-modals"
                  srcDoc={srcDoc}
                  className="w-full h-full border-0 bg-white"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col min-h-0 bg-[#070910] p-5 overflow-y-auto space-y-4">
            <div className="rounded-2xl p-4 bg-[#00FF88]/[0.06] border border-[#00FF88]/30 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#00FF88]">
                <Info className="w-4 h-4 shrink-0" />
                <span>Genuine Native Android (Kotlin + Jetpack Compose) Project</span>
              </div>
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                This mode generates real Kotlin, Compose, AndroidManifest, and Gradle KTS source files targeting Android 16 (SDK 36) — not a wrapped HTML website. Native Android APKs cannot execute inside a web browser; export the ZIP to compile in Android Studio or GitHub Actions.
              </p>
            </div>

            <div className="cyber-panel rounded-2xl p-4 space-y-3">
              <h3 className="text-xs font-semibold text-[#F8FAFC]">Project Specification</h3>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-[11px] text-[#94A3B8]">Project Name</div>
                  <div className="font-semibold text-[#F8FAFC] mt-0.5">{androidProjectName}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#94A3B8]">Application ID</div>
                  <div className="font-mono text-[#00F0FF] mt-0.5 truncate">{androidPkg}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#94A3B8]">Included Files</div>
                  <div className="font-mono text-[#F8FAFC] mt-0.5">{androidFiles.length} source + CI workflow</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#94A3B8]">Target Platform</div>
                  <div className="font-mono text-[#00FF88] mt-0.5">Android 16 (SDK 36) · Compose</div>
                </div>
              </div>
            </div>

            <div className="cyber-panel rounded-2xl p-4 space-y-2">
              <h3 className="text-xs font-semibold text-[#F8FAFC]">Build &amp; APK Compilation Notes</h3>
              <p className="text-xs text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                {androidBuildNotes}
              </p>
              <pre className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08] font-mono text-[11px] text-[#00F0FF] overflow-x-auto">
{`# Option A: Android Studio
1. Click "Export Android ZIP" above and unzip.
2. Open folder in Android Studio → Build → Build APK(s).

# Option B: GitHub Actions Automatic APK
1. Push unzipped files (includes .github/workflows/build-apk.yml) to GitHub.
2. Download app-debug.apk from GitHub Actions Artifacts.`}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* GitHub Export Helper Modal */}
      {showGithubModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl cyber-glass p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Push Project to GitHub</h3>
              <button
                type="button"
                onClick={() => setShowGithubModal(false)}
                className="text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Download your ZIP archive and initialize a repository with these commands:
            </p>
            <input
              type="text"
              value={repoName}
              onChange={(e) => setRepoName(e.target.value)}
              className="w-full bg-[#05050A] border border-white/[0.1] rounded-lg px-3 py-2 text-xs font-mono text-[#F8FAFC]"
            />
            <pre className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08] font-mono text-[11px] text-[#00FF88] overflow-x-auto">
{`unzip ${(studioMode === 'web' ? devProjectName : androidProjectName).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.zip -d ${repoName}
cd ${repoName}
git init && git add .
git commit -m "Initial build from FURQUAN AI Studio"
gh repo create ${repoName} --public --source=. --push`}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleExportZip()}
                className="px-3.5 py-2 rounded-lg bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
              >
                Download ZIP Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
