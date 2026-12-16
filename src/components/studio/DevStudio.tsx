import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Bot,
  Bug,
  CheckCircle2,
  Code2,
  Download,
  FolderGit2,
  Hammer,
  Info,
  Languages,
  Monitor,
  PackagePlus,
  Play,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  Tablet,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { decryptLocalSecret } from '../../services/vaultDb';
import { SafeMarkdown } from '../command/SafeMarkdown';
import { CodeEditor, type EditorDiagnosticItem } from './CodeEditor';
import { ProjectExplorer } from './ProjectExplorer';
import { GitHubPanel } from './GitHubPanel';
import {
  ANDROID_COMPOSE_FILES,
  ANDROID_PERMISSIONS,
  CAPACITOR_TEMPLATE_FILES,
  CODING_PROMPT_PRESETS,
  GENERATED_ANDROID_WORKFLOW,
} from './StudioTemplates';
import type { DevFile } from '../../types/os';

type CodingMode = 'build' | 'edit' | 'debug' | 'explain';
type StudioTarget = 'web' | 'react' | 'android' | 'capacitor';
type BottomTab = 'agent' | 'terminal' | 'problems';
type MobilePane = 'files' | 'editor' | 'preview' | 'agent';

function buildSandboxedDocument(files: DevFile[]): string {
  const htmlFile =
    files.find((f) => f.path.toLowerCase().endsWith('index.html')) ??
    files.find((f) => f.path.toLowerCase().endsWith('.html'));
  const cssFiles = files.filter((f) => f.path.toLowerCase().endsWith('.css'));
  const jsFiles = files.filter(
    (f) => f.path.toLowerCase().endsWith('.js') && !/\.(test|spec)\.js$/i.test(f.path)
  );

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
    '<!doctype html><html><head><meta charset="utf-8"></head><body style="background:#05050a;color:#f8fafc;font-family:sans-serif;padding:24px;"><h2>No index.html found</h2><p>Create or generate index.html to render live preview.</p></body></html>';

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
    selectedModel,
    setSelectedModel,
    providers,
    freeAiMode,
    customOpenAiBaseUrl,
    customOpenAiModel,
    setDevProject,
    updateDevFileContent,
    setActiveDevFile,
    addDevConsoleError,
    clearDevConsoleErrors,
    setDevPromptDraft,
    addLog,
    setSubAgent,
    createAbortController,
    activeAbortController,
    recordUsage,
  } = useOSStore();

  const [target, setTarget] = useState<StudioTarget>('web');
  const [codingMode, setCodingMode] = useState<CodingMode>('build');
  const [explainLang, setExplainLang] = useState<'en' | 'hi'>('en');
  const [prompt, setPrompt] = useState(devPromptDraft || '');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [previewKey, setPreviewKey] = useState(0);
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');
  const [bottomTab, setBottomTab] = useState<BottomTab>('agent');

  // Android local workspace state (kept separate until target === 'android')
  const [androidProjectName, setAndroidProjectName] = useState('FurquanFocusApp');
  const [androidPkg, setAndroidPkg] = useState('com.furquan.focusapp');
  const [androidFiles, setAndroidFiles] = useState<DevFile[]>(ANDROID_COMPOSE_FILES);
  const [activeAndroidFile, setActiveAndroidFile] = useState(ANDROID_COMPOSE_FILES[3].path);

  // Multi-tab & unsaved edit tracking
  const [openTabs, setOpenTabs] = useState<string[]>(() => devFiles.slice(0, 3).map((f) => f.path));
  const [dirtyPaths, setDirtyPaths] = useState<Set<string>>(new Set());

  // AI Agent & Runner state
  const [agentStatus, setAgentStatus] = useState<'idle' | 'planning' | 'coding' | 'checking' | 'done' | 'error'>('idle');
  const [agentPlan, setAgentPlan] = useState<string[]>([]);
  const [agentSummary, setAgentSummary] = useState('');
  const [agentExplanation, setAgentExplanation] = useState('');
  const [suggestedDeps, setSuggestedDeps] = useState<string[]>([]);
  const [diagnostics, setDiagnostics] = useState<EditorDiagnosticItem[]>([]);
  const [terminalLogs, setTerminalLogs] = useState<string[]>([
    '[STUDIO] Ready. Select a prompt or edit files directly — checks & builds run in an isolated sandbox.',
  ]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [buildStatus, setBuildStatus] = useState<'idle' | 'running' | 'passed' | 'failed' | 'cancelled'>('idle');
  const [installPkgInput, setInstallPkgInput] = useState('');
  const [showGithubModal, setShowGithubModal] = useState(false);

  // Confirmation dialog before overwriting dirty workspace files
  const [pendingReplace, setPendingReplace] = useState<{
    label: string;
    apply: () => Promise<void> | void;
  } | null>(null);

  const isAndroid = target === 'android';
  const currentFiles = isAndroid ? androidFiles : devFiles;
  const currentActivePath = isAndroid ? activeAndroidFile : activeDevFile;
  const currentProjectTitle = isAndroid ? androidProjectName : devProjectName;

  useEffect(() => {
    if (devPromptDraft) {
      setPrompt(devPromptDraft);
      setDevPromptDraft('');
    }
  }, [devPromptDraft, setDevPromptDraft]);

  useEffect(() => {
    // Keep openTabs valid when switching between Web and Android targets or loading projects
    const paths = new Set(currentFiles.map((f) => f.path));
    setOpenTabs((prev) => {
      const kept = prev.filter((p) => paths.has(p));
      if (kept.length > 0) {
        if (!kept.includes(currentActivePath) && paths.has(currentActivePath)) {
          return [...kept, currentActivePath];
        }
        return kept;
      }
      return currentFiles.slice(0, 3).map((f) => f.path);
    });
  }, [isAndroid, currentFiles, currentActivePath]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.source === 'furquan-dev-preview' && e.data.type === 'error') {
        const msg = String(e.data.message || 'Runtime error');
        addDevConsoleError(msg);
        setTerminalLogs((prev) => [...prev.slice(-120), `[PREVIEW ERR] ${msg}`]);
        setDiagnostics((prev) => [
          ...prev.slice(0, 19),
          { file: 'app.js', line: 1, column: 1, severity: 'error', message: msg },
        ]);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [addDevConsoleError]);

  const appendLogs = (lines: string[]) => {
    setTerminalLogs((prev) => [...prev.slice(-150), ...lines]);
  };

  const selectFile = (filePath: string) => {
    if (isAndroid) setActiveAndroidFile(filePath);
    else setActiveDevFile(filePath);
    setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
    if (window.innerWidth < 1024) setMobilePane('editor');
  };

  const closeTab = (filePath: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== filePath);
      if (filePath === currentActivePath && next.length > 0) {
        const nextActive = next[next.length - 1];
        if (isAndroid) setActiveAndroidFile(nextActive);
        else setActiveDevFile(nextActive);
      }
      return next;
    });
  };

  const updateContent = (filePath: string, nextContent: string) => {
    setDirtyPaths((prev) => new Set(prev).add(filePath));
    if (isAndroid) {
      setAndroidFiles((prev) =>
        prev.map((f) => (f.path === filePath ? { ...f, content: nextContent } : f))
      );
    } else {
      updateDevFileContent(filePath, nextContent);
    }
  };

  const applyWorkspaceReplacement = (label: string, action: () => Promise<void> | void) => {
    if (dirtyPaths.size > 0) {
      setPendingReplace({ label, apply: action });
    } else {
      void action();
    }
  };

  const createFile = (newPath: string) => {
    if (currentFiles.some((f) => f.path === newPath)) {
      appendLogs([`[WARN] Skipped creating "${newPath}" — file already exists.`]);
      selectFile(newPath);
      return;
    }
    const ext = newPath.split('.').pop()?.toLowerCase() ?? 'text';
    const nextFile: DevFile = {
      path: newPath,
      language: ext,
      content: `// ${newPath}\n`,
    };
    if (isAndroid) {
      setAndroidFiles((prev) => [...prev, nextFile]);
    } else {
      void setDevProject(devProjectName, devFramework, [...devFiles, nextFile]);
    }
    selectFile(newPath);
    appendLogs([`[FILE] Created ${newPath}`]);
  };

  const createFolder = (folderPath: string) => {
    const clean = folderPath.replace(/\/+$/, '');
    const gitkeep = `${clean}/.gitkeep`;
    createFile(gitkeep);
  };

  const renameOrMoveFile = (oldPath: string, newPath: string) => {
    if (oldPath === newPath) return;
    if (currentFiles.some((f) => f.path === newPath)) {
      appendLogs([`[ERR] Cannot move to "${newPath}" — destination file already exists.`]);
      return;
    }
    const updated = currentFiles.map((f) => (f.path === oldPath ? { ...f, path: newPath } : f));
    if (isAndroid) {
      setAndroidFiles(updated);
      if (activeAndroidFile === oldPath) setActiveAndroidFile(newPath);
    } else {
      void setDevProject(devProjectName, devFramework, updated);
      if (activeDevFile === oldPath) setActiveDevFile(newPath);
    }
    setOpenTabs((prev) => prev.map((p) => (p === oldPath ? newPath : p)));
    appendLogs([`[FILE] Moved ${oldPath} -> ${newPath}`]);
  };

  const deleteFile = (targetPath: string) => {
    if (currentFiles.length <= 1) {
      appendLogs(['[WARN] Keep at least one file in the project workspace.']);
      return;
    }
    const remaining = currentFiles.filter((f) => f.path !== targetPath);
    if (isAndroid) {
      setAndroidFiles(remaining);
      if (activeAndroidFile === targetPath) setActiveAndroidFile(remaining[0].path);
    } else {
      void setDevProject(devProjectName, devFramework, remaining);
      if (activeDevFile === targetPath) setActiveDevFile(remaining[0].path);
    }
    closeTab(targetPath);
    appendLogs([`[FILE] Deleted ${targetPath}`]);
  };

  // Run isolated backend execution (check / build / test / install / android_check)
  const runExecution = async (
    action: 'check' | 'build' | 'test' | 'install' | 'android_check',
    filesOverride?: DevFile[],
    packages?: string[]
  ) => {
    const runId = `run_${Date.now().toString(36)}`;
    setActiveRunId(runId);
    setBuildStatus('running');
    setBottomTab('terminal');
    appendLogs([`[EXEC] Starting "${action}" in isolated sandbox (${runId})...`]);

    try {
      const ctrl = createAbortController();
      const res = await apiClient.execStudio(
        { runId, action, files: filesOverride ?? currentFiles, packages },
        ctrl.signal
      );
      appendLogs(res.logs);
      setDiagnostics(res.diagnostics);
      setBuildStatus(res.status === 'passed' ? 'passed' : res.status === 'cancelled' ? 'cancelled' : 'failed');

      if (res.updatedFiles && res.updatedFiles.length > 0 && !isAndroid) {
        const merged = [...(filesOverride ?? devFiles)];
        for (const uf of res.updatedFiles) {
          const idx = merged.findIndex((x) => x.path === uf.path);
          if (idx >= 0) merged[idx] = uf;
          else merged.push(uf);
        }
        await setDevProject(devProjectName, devFramework, merged);
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution failed';
      appendLogs([`[ERR] ${msg}`]);
      setBuildStatus('failed');
      return null;
    } finally {
      setActiveRunId(null);
    }
  };

  const handleStopAll = async () => {
    activeAbortController?.abort();
    if (activeRunId) {
      await apiClient.cancelStudioExec(activeRunId).catch(() => {});
    }
    setAgentStatus('idle');
    setBuildStatus('cancelled');
    appendLogs(['[STOP] Stopped active AI agent or build runner job.']);
  };

  const resolveSelectedProviderConfig = async () => {
    const colonIdx = selectedModel.indexOf(':');
    if (colonIdx <= 0 || selectedModel.startsWith('gemini')) return undefined;
    const providerId = selectedModel.slice(0, colonIdx);
    const modelId =
      providerId === 'custom-openai'
        ? customOpenAiModel || selectedModel.slice(colonIdx + 1)
        : selectedModel.slice(colonIdx + 1);
    const apiKey = (await decryptLocalSecret(providerId)) ?? '';
    if (!apiKey) {
      throw new Error(`No encrypted key saved for ${providerId}. Add your key in Models or select Gemini.`);
    }
    return {
      providerId,
      modelId,
      apiKey,
      customBaseUrl: providerId === 'custom-openai' ? customOpenAiBaseUrl : undefined,
    };
  };

  // Unified AI Coding Agent Workflow (Build, Edit, Debug, Explain)
  const runCodingAgent = async (overrideMode?: CodingMode, overridePrompt?: string) => {
    const effectiveMode = overrideMode ?? codingMode;
    const effectivePrompt = (
      overridePrompt ??
      (prompt.trim() ||
        (effectiveMode === 'debug'
          ? 'Fix all runtime and syntax errors in this project.'
          : effectiveMode === 'explain'
            ? `Explain ${currentActivePath} clearly.`
            : ''))
    ).trim();

    if (!effectivePrompt || agentStatus === 'planning' || agentStatus === 'coding') return;

    const executeAgent = async () => {
      setAgentStatus('planning');
      setBottomTab('agent');
      setSubAgent(
        isAndroid ? 'android_dev' : 'web_builder',
        'working',
        `${effectiveMode.toUpperCase()}: ${effectivePrompt.slice(0, 38)}`
      );
      appendLogs([`[AI-${effectiveMode.toUpperCase()}] Starting with model "${selectedModel}"...`]);

      try {
        const providerConfig = await resolveSelectedProviderConfig();
        setAgentStatus('coding');
        const ctrl = createAbortController();

        const res = await apiClient.runCodingAgent(
          {
            mode: effectiveMode,
            prompt: effectivePrompt,
            targetType: target,
            explainLanguage: explainLang,
            selectedFilePath: currentActivePath,
            files: currentFiles,
            errors: [
              ...devConsoleErrors,
              ...diagnostics.map((d) => `${d.file}:${d.line}: ${d.message}`),
            ],
            modelPreference: selectedModel,
            freeAiMode,
            providerConfig,
          },
          ctrl.signal
        );

        setAgentPlan(res.plan ?? []);
        setAgentSummary(res.summary ?? '');
        setAgentExplanation(res.explanation ?? '');
        setSuggestedDeps(res.dependencies ?? []);

        if (effectiveMode !== 'explain' && Array.isArray(res.files) && res.files.length > 0) {
          if (isAndroid) {
            setAndroidProjectName(res.projectName || androidProjectName);
            setAndroidFiles(res.files);
            setActiveAndroidFile(
              res.files.find((f) => f.path.endsWith('MainActivity.kt'))?.path ?? res.files[0].path
            );
            setOpenTabs(res.files.slice(0, 4).map((f) => f.path));
          } else {
            await setDevProject(
              res.projectName || devProjectName,
              res.framework || target.toUpperCase(),
              res.files
            );
            setOpenTabs(res.files.slice(0, 4).map((f) => f.path));
            clearDevConsoleErrors();
            setPreviewKey((k) => k + 1);
          }
          setDirtyPaths(new Set());

          setAgentStatus('checking');
          appendLogs([
            `[AI] Generated ${res.files.length} file(s) via ${res.modelUsed} (${res.latencyMs}ms). Running project verification...`,
          ]);
          await runExecution(isAndroid ? 'android_check' : 'check', res.files);
        } else {
          appendLogs([`[AI-EXPLAIN] Generated ${explainLang === 'hi' ? 'Hindi' : 'English'} explanation via ${res.modelUsed}.`]);
        }

        await recordUsage({
          provider: providerConfig?.providerId || 'Google Gemini (Built-in)',
          model: res.modelUsed,
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          totalTokens: res.usage.totalTokens,
          estimatedCostUsd: 0,
          feature: `Coding Studio (${effectiveMode})`,
        });

        setAgentStatus('done');
        setSubAgent(isAndroid ? 'android_dev' : 'web_builder', 'done', res.summary || 'Completed');
        addLog('success', 'CODING-STUDIO', `${effectiveMode.toUpperCase()} completed via ${res.modelUsed}.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Coding agent failed';
        setAgentStatus('error');
        appendLogs([`[AI ERR] ${msg}`]);
        setSubAgent(isAndroid ? 'android_dev' : 'web_builder', 'error', msg);
        addLog('error', 'CODING-STUDIO', msg);
      }
    };

    if (effectiveMode === 'build' && dirtyPaths.size > 0) {
      setPendingReplace({
        label: 'Replace unsaved workspace edits with a fresh Build Mode generation?',
        apply: executeAgent,
      });
    } else {
      await executeAgent();
    }
  };

  // Toggle AndroidManifest.xml permission cleanly
  const toggleAndroidPermission = (permName: string) => {
    const manifestFile = androidFiles.find((f) => f.path.endsWith('AndroidManifest.xml'));
    if (!manifestFile) return;
    let next = manifestFile.content;
    const tag = `    <uses-permission android:name="${permName}" />`;
    if (next.includes(permName)) {
      next = next.replace(new RegExp(`\\s*<uses-permission[^>]*${permName.replace(/\./g, '\\.')}[^>]*/>`, 'g'), '');
    } else if (next.includes('<application')) {
      next = next.replace('<application', `${tag}\n    <application`);
    }
    setAndroidFiles((prev) =>
      prev.map((f) => (f.path === manifestFile.path ? { ...f, content: next } : f))
    );
    appendLogs([`[MANIFEST] Updated ${permName} in AndroidManifest.xml`]);
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    currentFiles.forEach((f) => zip.file(f.path, f.content));
    if (isAndroid || target === 'capacitor') {
      zip.file('.github/workflows/build-apk.yml', GENERATED_ANDROID_WORKFLOW);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentProjectTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'furquan-project'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    appendLogs([`[ZIP] Exported ${currentFiles.length} file(s) cleanly.`]);
  };

  const srcDoc = useMemo(() => buildSandboxedDocument(devFiles), [devFiles]);

  const availableModels = useMemo(() => {
    const list = [
      { id: 'auto', label: 'Gemini Auto (Built-in)', tier: 'Quota' },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash', tier: 'Quota' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash-Lite', tier: 'Fast' },
    ];
    if (providers.find((p) => p.id === 'groq')?.hasLocalCredential) {
      list.push({ id: 'groq:llama-3.3-70b-versatile', label: 'Groq Llama 3.3 70B', tier: 'Free Quota' });
    }
    if (providers.find((p) => p.id === 'openrouter')?.hasLocalCredential) {
      list.push({
        id: 'openrouter:meta-llama/llama-3.3-70b-instruct:free',
        label: 'OpenRouter Llama 3.3 :free',
        tier: 'Community Free',
      });
    }
    if (providers.find((p) => p.id === 'custom-openai')?.hasLocalCredential) {
      list.push({ id: 'custom-openai:custom', label: 'Custom OpenAI HTTPS', tier: 'Custom' });
    }
    if (!freeAiMode && providers.find((p) => p.id === 'openai')?.hasLocalCredential) {
      list.push({ id: 'openai:gpt-4o', label: 'OpenAI GPT-4o', tier: 'Paid API' });
    }
    return list;
  }, [providers, freeAiMode]);

  const isWorking = agentStatus === 'planning' || agentStatus === 'coding' || agentStatus === 'checking' || buildStatus === 'running';

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden bg-[#05050A]">
      {/* Top Coding Studio Header Toolbar */}
      <div className="px-3 sm:px-4 py-2 border-b border-white/[0.08] bg-[#0B0F17] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          {/* Animated AI Coding Assistant Status */}
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#05050A] border border-white/[0.08]">
            <Bot
              className={`w-4 h-4 ${
                isWorking
                  ? 'text-[#00F0FF] animate-bounce'
                  : agentStatus === 'error'
                    ? 'text-[#FF2A5F]'
                    : 'text-[#00FF88]'
              }`}
            />
            <span className="text-xs font-semibold text-[#F8FAFC] whitespace-nowrap">Coding Studio</span>
            <span className="text-[10px] font-mono text-[#00F0FF] uppercase">{agentStatus}</span>
          </div>

          {/* 4 AI Coding Modes */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#05050A] border border-white/[0.08]">
            {(
              [
                { id: 'build', label: 'Build', icon: Hammer },
                { id: 'edit', label: 'Edit', icon: Code2 },
                { id: 'debug', label: 'Debug', icon: Bug },
                { id: 'explain', label: 'Explain', icon: Languages },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setCodingMode(m.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                    codingMode === m.id
                      ? 'bg-[#00F0FF]/18 text-[#00F0FF]'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          {codingMode === 'explain' && (
            <button
              type="button"
              onClick={() => setExplainLang((l) => (l === 'en' ? 'hi' : 'en'))}
              className="px-2.5 py-1 rounded-lg bg-[#0088FF]/15 border border-[#0088FF]/40 text-[#93C5FD] text-xs font-medium cursor-pointer"
            >
              {explainLang === 'hi' ? 'Hindi Explain' : 'English Explain'}
            </button>
          )}

          {/* Target Stack Switcher */}
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value as StudioTarget)}
            aria-label="Target platform"
            className="bg-[#05050A] border border-white/[0.08] rounded-lg px-2.5 py-1 text-xs font-medium text-[#CBD5E1] cursor-pointer"
          >
            <option value="web">Web (HTML/CSS/JS)</option>
            <option value="react">React App</option>
            <option value="android">Android (Kotlin Compose)</option>
            <option value="capacitor">Capacitor Mobile</option>
          </select>
        </div>

        {/* Right Controls: Model Picker, Run Checks, GitHub, ZIP */}
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="AI Coding Model"
            className="bg-[#05050A] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC] max-w-[175px]"
          >
            {availableModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.tier})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={isWorking}
            onClick={() => void runExecution(isAndroid ? 'android_check' : 'build')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00FF88]/12 hover:bg-[#00FF88]/20 border border-[#00FF88]/35 text-[#00FF88] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3 h-3" />
            <span>{isAndroid ? 'Verify Kotlin' : 'Build Check'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGithubModal(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#05050A] hover:bg-white/[0.06] border border-white/[0.1] text-[#CBD5E1] text-xs font-medium cursor-pointer"
          >
            <FolderGit2 className="w-3.5 h-3.5 text-[#00F0FF]" />
            <span className="hidden sm:inline">GitHub</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ZIP</span>
          </button>
        </div>
      </div>

      {/* Prompt Input & Quick Templates */}
      <div className="px-3 sm:px-4 py-2 border-b border-white/[0.08] bg-[#0D1117]/80 shrink-0 space-y-1.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runCodingAgent();
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              codingMode === 'build'
                ? 'Describe what to build (website, quiz app, e-commerce, portfolio, login system, Android Compose app)...'
                : codingMode === 'edit'
                  ? 'Describe edits to apply across your project files...'
                  : codingMode === 'debug'
                    ? 'Describe the bug or click Debug Now to fix reported errors...'
                    : 'Ask what any file or function does (English or Hindi)...'
            }
            className="flex-1 min-w-[220px] bg-[#05050A] border border-white/[0.1] rounded-xl px-3.5 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#00F0FF]"
          />

          {isWorking ? (
            <button
              type="button"
              onClick={() => void handleStopAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF2A5F] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim() && codingMode === 'build'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-45 text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {codingMode === 'build'
                  ? 'Build App'
                  : codingMode === 'edit'
                    ? 'Apply Edit'
                    : codingMode === 'debug'
                      ? 'Debug & Fix'
                      : 'Explain Code'}
              </span>
            </button>
          )}
        </form>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <span className="text-[10px] font-mono text-[#64748B] shrink-0">Templates:</span>
          {CODING_PROMPT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                const load = () => {
                  setTarget(preset.target);
                  setPrompt(preset.prompt);
                  if (preset.files) {
                    void setDevProject(preset.label, 'Capacitor Web + Android', preset.files);
                    setOpenTabs(preset.files.map((f) => f.path));
                  } else if (preset.target === 'android') {
                    setAndroidFiles(ANDROID_COMPOSE_FILES);
                  }
                };
                if (preset.files) applyWorkspaceReplacement(`Load ${preset.label} template?`, load);
                else load();
              }}
              className="px-2 py-0.5 rounded-md bg-[#05050A] border border-white/[0.08] hover:border-[#00F0FF]/45 text-[11px] text-[#CBD5E1] cursor-pointer whitespace-nowrap shrink-0"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Responsive Tabs (Files / Editor / Preview / Agent) */}
      <div className="lg:hidden flex items-center border-b border-white/[0.08] bg-[#0B0F17] px-2 shrink-0">
        {(
          [
            { id: 'files', label: 'Files' },
            { id: 'editor', label: 'Editor' },
            { id: 'preview', label: isAndroid ? 'Android' : 'Preview' },
            { id: 'agent', label: 'Agent' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobilePane(tab.id)}
            className={`flex-1 py-2 text-xs font-semibold border-b-2 cursor-pointer ${
              mobilePane === tab.id
                ? 'border-[#00F0FF] text-[#00F0FF]'
                : 'border-transparent text-[#94A3B8]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main 3-Pane Workspace + Bottom Terminal */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden pb-14 md:pb-0">
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
          {/* Left: Project Explorer (2 cols on lg) */}
          <div className={`lg:col-span-2 min-h-0 overflow-hidden ${mobilePane === 'files' ? 'flex flex-col h-full' : 'hidden lg:flex lg:flex-col'}`}>
            <ProjectExplorer
              projectName={currentProjectTitle}
              files={currentFiles}
              activePath={currentActivePath}
              onSelectFile={selectFile}
              onCreateFile={createFile}
              onCreateFolder={createFolder}
              onRenameOrMoveFile={renameOrMoveFile}
              onDeleteFile={deleteFile}
              onImportFiles={(imported, name) => {
                applyWorkspaceReplacement(`Replace workspace with ${imported.length} imported files from "${name}"?`, async () => {
                  if (isAndroid) {
                    setAndroidProjectName(name);
                    setAndroidFiles(imported);
                    setActiveAndroidFile(imported[0].path);
                  } else {
                    await setDevProject(name, 'Imported Workspace', imported);
                  }
                  setOpenTabs(imported.slice(0, 4).map((f) => f.path));
                  setDirtyPaths(new Set());
                  appendLogs([`[IMPORT] Loaded ${imported.length} file(s) from "${name}".`]);
                });
              }}
              onExportZip={() => void handleExportZip()}
            />
          </div>

          {/* Center: Multi-Tab CodeMirror 6 Editor (5 cols on lg) */}
          <div className={`lg:col-span-5 min-h-0 overflow-hidden border-r border-white/[0.08] ${mobilePane === 'editor' ? 'flex flex-col h-full' : 'hidden lg:flex lg:flex-col'}`}>
            <CodeEditor
              files={currentFiles}
              openTabs={openTabs}
              activePath={currentActivePath}
              dirtyPaths={dirtyPaths}
              diagnostics={diagnostics}
              onSelectTab={selectFile}
              onCloseTab={closeTab}
              onChangeContent={updateContent}
            />
          </div>

          {/* Right: Sandboxed Live Web Preview OR Native Android App Builder (5 cols on lg) */}
          <div className={`lg:col-span-5 min-h-0 overflow-hidden flex flex-col bg-[#070910] ${mobilePane === 'preview' ? 'flex h-full' : 'hidden lg:flex'}`}>
            {!isAndroid ? (
              <>
                <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-[#F8FAFC] truncate">Sandboxed Preview</span>
                    {devConsoleErrors.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void runCodingAgent('debug', 'Fix all reported preview runtime errors cleanly.')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FF2A5F]/15 border border-[#FF2A5F]/40 text-[11px] text-[#FDA4AF] cursor-pointer"
                      >
                        <Bug className="w-3 h-3" />
                        <span>Fix {devConsoleErrors.length}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(
                      [
                        { id: 'desktop', icon: Monitor, label: 'Desktop' },
                        { id: 'tablet', icon: Tablet, label: 'Tablet' },
                        { id: 'mobile', icon: Smartphone, label: 'Mobile' },
                      ] as const
                    ).map((vp) => {
                      const Icon = vp.icon;
                      return (
                        <button
                          key={vp.id}
                          type="button"
                          onClick={() => setViewport(vp.id)}
                          title={vp.label}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            viewport === vp.id ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
                      title="Refresh sandboxed preview"
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-auto p-3 flex items-center justify-center">
                  <div
                    className={`h-full rounded-xl overflow-hidden border border-white/[0.1] bg-white transition-all duration-200 ${
                      viewport === 'mobile'
                        ? 'w-[375px] max-w-full'
                        : viewport === 'tablet'
                          ? 'w-[768px] max-w-full'
                          : 'w-full'
                    }`}
                  >
                    <iframe
                      key={previewKey}
                      title="FURQUAN AI Sandboxed Preview"
                      sandbox="allow-scripts allow-forms allow-modals"
                      srcDoc={srcDoc}
                      className="w-full h-full border-0"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="p-3.5 rounded-xl bg-[#00FF88]/[0.06] border border-[#00FF88]/30 space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#00FF88]">
                    <Info className="w-4 h-4 shrink-0" />
                    <span>Android App Builder (Kotlin + Jetpack Compose + Capacitor)</span>
                  </div>
                  <p className="text-[11px] text-[#CBD5E1] leading-relaxed">
                    Edit AndroidManifest.xml permissions, package ID, and Kotlin source on the left. Real APK binaries build through GitHub Actions CI or Android Studio—export the ZIP or push via GitHub integration to download built APKs.
                  </p>
                </div>

                <div className="cyber-panel rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-[#F8FAFC]">Manifest &amp; Package Configuration</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={androidProjectName}
                      onChange={(e) => setAndroidProjectName(e.target.value)}
                      placeholder="App Name"
                      className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC]"
                    />
                    <input
                      type="text"
                      value={androidPkg}
                      onChange={(e) => setAndroidPkg(e.target.value)}
                      placeholder="com.furquan.app"
                      className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#00FF88]"
                    />
                  </div>
                  <div className="text-[11px] text-[#94A3B8] pt-1">AndroidManifest.xml Permissions</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ANDROID_PERMISSIONS.map((perm) => {
                      const manifest = androidFiles.find((f) => f.path.endsWith('AndroidManifest.xml'))?.content ?? '';
                      const active = manifest.includes(perm.id);
                      return (
                        <button
                          key={perm.id}
                          type="button"
                          onClick={() => toggleAndroidPermission(perm.id)}
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono text-left cursor-pointer ${
                            active
                              ? 'bg-[#00FF88]/12 border-[#00FF88]/40 text-[#00FF88]'
                              : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8]'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {perm.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="cyber-panel rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F8FAFC]">APK Build &amp; CI Workflow</span>
                    <button
                      type="button"
                      onClick={() => setShowGithubModal(true)}
                      className="text-[11px] text-[#00F0FF] hover:underline cursor-pointer"
                    >
                      Open GitHub CI &amp; APK Artifacts →
                    </button>
                  </div>
                  <pre className="p-2.5 rounded-lg bg-[#05050A] border border-white/[0.08] text-[10px] font-mono text-[#CBD5E1] overflow-x-auto">
{`./gradlew :app:assembleDebug --no-daemon
# Artifact: app/build/outputs/apk/debug/app-debug.apk`}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Panel: AI Agent Plan, Build Terminal & Problems */}
        <div
          className={`h-52 lg:h-48 border-t border-white/[0.08] bg-[#080B12] flex flex-col shrink-0 ${
            mobilePane === 'agent' ? 'flex h-full lg:h-48' : 'hidden lg:flex'
          }`}
        >
          <div className="px-3 py-1.5 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setBottomTab('agent')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  bottomTab === 'agent' ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                AI Agent Plan
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('terminal')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  bottomTab === 'terminal' ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <Terminal className="w-3 h-3" />
                <span>Build Terminal</span>
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('problems')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  bottomTab === 'problems' ? 'bg-[#00F0FF]/15 text-[#00F0FF]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Problems ({diagnostics.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-mono uppercase text-[#94A3B8] mr-1">
                Build: <strong className={buildStatus === 'passed' ? 'text-[#00FF88]' : buildStatus === 'failed' ? 'text-[#FF2A5F]' : 'text-[#00F0FF]'}>{buildStatus}</strong>
              </span>

              <button
                type="button"
                disabled={isWorking}
                onClick={() => void runExecution(isAndroid ? 'android_check' : 'check')}
                className="px-2 py-1 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#CBD5E1] cursor-pointer"
              >
                Check
              </button>
              {!isAndroid && (
                <>
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => void runExecution('build')}
                    className="px-2 py-1 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#CBD5E1] cursor-pointer"
                  >
                    Build
                  </button>
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => void runExecution('test')}
                    className="px-2 py-1 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#CBD5E1] cursor-pointer"
                  >
                    Run Tests
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setTerminalLogs([])}
                className="px-2 py-1 rounded text-[11px] text-[#64748B] hover:text-[#F8FAFC] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 text-xs">
            {bottomTab === 'agent' && (
              <div className="space-y-2.5">
                {agentSummary && (
                  <div className="flex items-center gap-2 text-xs text-[#00FF88]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{agentSummary}</span>
                  </div>
                )}

                {agentPlan.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-[#94A3B8]">Execution Plan</div>
                    <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-[#CBD5E1]">
                      {agentPlan.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {suggestedDeps.length > 0 && !isAndroid && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] text-[#94A3B8]">Suggested packages:</span>
                    {suggestedDeps.map((dep) => (
                      <span key={dep} className="font-mono text-[11px] text-[#00F0FF]">
                        {dep}
                      </span>
                    ))}
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => void runExecution('install', currentFiles, suggestedDeps)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-semibold cursor-pointer"
                    >
                      <PackagePlus className="w-3 h-3" />
                      <span>Install Approved Deps</span>
                    </button>
                  </div>
                )}

                {agentExplanation && (
                  <div className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08]">
                    <SafeMarkdown text={agentExplanation} />
                  </div>
                )}

                {!agentSummary && agentPlan.length === 0 && !agentExplanation && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[#64748B]">
                    <span>
                      Enter an instruction above using Build, Edit, Debug, or Explain (Hindi/English). Saved projects ({devSavedProjects.length}) stay synced locally.
                    </span>
                    {devSavedProjects.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        {devSavedProjects.slice(0, 3).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              applyWorkspaceReplacement(`Load saved project "${p.name}"?`, () =>
                                setDevProject(p.name, p.framework, p.files)
                              )
                            }
                            className="px-2 py-1 rounded bg-[#0D1117] border border-white/[0.08] text-[11px] text-[#CBD5E1] hover:text-[#00F0FF] cursor-pointer"
                          >
                            Load: {p.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {bottomTab === 'terminal' && (
              <div className="space-y-2">
                {!isAndroid && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const pkgs = installPkgInput
                        .split(/[,\s]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      if (pkgs.length > 0) {
                        setInstallPkgInput('');
                        void runExecution('install', currentFiles, pkgs);
                      }
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={installPkgInput}
                      onChange={(e) => setInstallPkgInput(e.target.value)}
                      placeholder="Install npm package in isolated sandbox (e.g. dayjs, canvas-confetti)..."
                      className="flex-1 bg-[#05050A] border border-white/[0.08] rounded-lg px-2.5 py-1 text-[11px] font-mono text-[#F8FAFC]"
                    />
                    <button
                      type="submit"
                      disabled={isWorking || !installPkgInput.trim()}
                      className="px-2.5 py-1 rounded-lg bg-[#00F0FF]/15 text-[#00F0FF] text-[11px] font-semibold cursor-pointer"
                    >
                      npm install
                    </button>
                  </form>
                )}

                <div className="font-mono text-[11px] space-y-0.5 text-[#CBD5E1]">
                  {terminalLogs.map((line, i) => (
                    <div
                      key={i}
                      className={
                        line.includes('[ERR]') || line.includes('[FAIL]')
                          ? 'text-[#FDA4AF]'
                          : line.includes('[OK]') || line.includes('[DONE]')
                            ? 'text-[#00FF88]'
                            : 'text-[#CBD5E1]'
                      }
                    >
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {bottomTab === 'problems' && (
              <div className="space-y-1.5">
                {diagnostics.length === 0 ? (
                  <div className="text-[#00FF88] font-mono text-[11px]">
                    0 syntax or runtime problems detected.
                  </div>
                ) : (
                  <>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void runCodingAgent('debug', 'Fix all listed diagnostics in the project files.')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#FFB800]/15 text-[#FFB800] text-[11px] font-semibold cursor-pointer"
                      >
                        <Wrench className="w-3 h-3" />
                        <span>Auto-Fix All with AI</span>
                      </button>
                    </div>
                    {diagnostics.map((d, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => selectFile(d.file)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#FF2A5F]/10 border border-[#FF2A5F]/25 flex items-center gap-2 text-[11px] font-mono text-[#FDA4AF] cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-[#FF2A5F] shrink-0" />
                        <span className="text-[#00F0FF] shrink-0">
                          {d.file}:{d.line}
                        </span>
                        <span className="truncate">{d.message}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Overwrite Confirmation Dialog */}
      {pendingReplace && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setPendingReplace(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl cyber-glass p-5 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-semibold text-[#F8FAFC]">Unsaved Workspace Edits</h4>
            <p className="text-xs text-[#94A3B8]">
              {pendingReplace.label} ({dirtyPaths.size} modified file{dirtyPaths.size === 1 ? '' : 's'}).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingReplace(null)}
                className="px-3 py-1.5 rounded-lg text-xs text-[#94A3B8] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const fn = pendingReplace.apply;
                  setPendingReplace(null);
                  void fn();
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#FFB800] text-[#05050A] text-xs font-semibold cursor-pointer"
              >
                Confirm Replace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GitHub OAuth Integration Modal */}
      <GitHubPanel
        open={showGithubModal}
        onClose={() => setShowGithubModal(false)}
        files={currentFiles}
        projectName={currentProjectTitle}
        onImportProject={(imported, repoName) => {
          applyWorkspaceReplacement(`Replace current workspace with files from ${repoName}?`, async () => {
            if (isAndroid) {
              setAndroidProjectName(repoName);
              setAndroidFiles(imported);
              setActiveAndroidFile(imported[0].path);
            } else {
              await setDevProject(repoName, 'GitHub Repository', imported);
            }
            setOpenTabs(imported.slice(0, 4).map((f) => f.path));
            setDirtyPaths(new Set());
            setShowGithubModal(false);
          });
        }}
        onExportZip={() => void handleExportZip()}
        onLog={addLog}
      />
    </div>
  );
};
