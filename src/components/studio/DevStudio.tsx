import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Bug,
  Download,
  FileCode2,
  FolderGit2,
  Monitor,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Tablet,
  X,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import type { DevFile } from '../../types/os';

function buildSandboxedDocument(files: DevFile[]): string {
  const htmlFile =
    files.find((f) => f.path.toLowerCase().endsWith('index.html')) ??
    files.find((f) => f.path.toLowerCase().endsWith('.html'));
  const cssFiles = files.filter((f) => f.path.toLowerCase().endsWith('.css'));
  const jsFiles = files.filter((f) => f.path.toLowerCase().endsWith('.js'));

  const errorBridgeScript = `<script>
(function(){
  function sendErr(msg){
    try { parent.postMessage({ source: 'aether-dev-preview', type: 'error', message: String(msg) }, '*'); } catch(e){}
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

  // Inline local stylesheets and remove relative link tags so iframe renders offline reliably
  const combinedCss = cssFiles.map((f) => `/* ${f.path} */\n${f.content}`).join('\n');
  doc = doc.replace(/<link[^>]*href=["']\.\/?[^"']+\.css["'][^>]*>/gi, '');
  if (combinedCss) {
    if (doc.includes('</head>')) {
      doc = doc.replace('</head>', `<style>${combinedCss}</style>\n</head>`);
    } else {
      doc = `<style>${combinedCss}</style>\n${doc}`;
    }
  }

  // Inject error bridge in head
  if (doc.includes('</head>')) {
    doc = doc.replace('</head>', `${errorBridgeScript}\n</head>`);
  } else {
    doc = `${errorBridgeScript}\n${doc}`;
  }

  // Inline local JS files
  const combinedJs = jsFiles.map((f) => `// ${f.path}\n${f.content}`).join('\n');
  doc = doc.replace(/<script[^>]*src=["']\.\/?[^"']+\.js["'][^>]*><\/script>/gi, '');
  if (combinedJs) {
    if (doc.includes('</body>')) {
      doc = doc.replace('</body>', `<script>${combinedJs}</script>\n</body>`);
    } else {
      doc = `${doc}\n<script>${combinedJs}</script>`;
    }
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

  const [prompt, setPrompt] = useState(
    devPromptDraft || ''
  );
  const [targetType, setTargetType] = useState<'web' | 'mobile'>('web');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [generating, setGenerating] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [showGithubModal, setShowGithubModal] = useState(false);
  const [repoName, setRepoName] = useState('aetheros-generated-app');

  useEffect(() => {
    if (devPromptDraft) {
      setPrompt(devPromptDraft);
      setDevPromptDraft('');
    }
  }, [devPromptDraft, setDevPromptDraft]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.source === 'aether-dev-preview' && e.data.type === 'error') {
        const msg = String(e.data.message || 'Runtime error');
        addDevConsoleError(msg);
        addLog('error', 'PREVIEW', msg);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [addDevConsoleError, addLog]);

  const currentFile = devFiles.find((f) => f.path === activeDevFile) ?? devFiles[0];
  const srcDoc = useMemo(() => buildSandboxedDocument(devFiles), [devFiles]);
  const lineCount = (currentFile?.content ?? '').split('\n').length;

  const handleGenerate = async (isSelfHeal = false) => {
    const effectivePrompt = isSelfHeal
      ? `Fix all console/runtime errors in "${devProjectName}" cleanly.`
      : prompt.trim();
    if (!effectivePrompt || generating) return;

    setGenerating(true);
    setSubAgent('coder', 'working', isSelfHeal ? 'Self-healing sandbox errors...' : `Generating: ${effectivePrompt.slice(0, 42)}`);
    addLog(
      'agent',
      'DEV-STUDIO',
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
        await setDevProject(res.projectName || 'Aether Generated App', res.framework || 'HTML5 + JS', res.files);
        setPreviewKey((k) => k + 1);
        addLog(
          'success',
          'DEV-STUDIO',
          `${isSelfHeal ? 'Self-healed' : 'Built'} "${res.projectName}" (${res.files.length} files in ${res.latencyMs}ms).`
        );
        setSubAgent('coder', 'done', `${res.projectName} ready`);
      }

      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: isSelfHeal ? 'Auto-Debugger' : 'Dev Studio Builder',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation failed';
      addLog('error', 'DEV-STUDIO', msg);
      setSubAgent('coder', 'halted', msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    devFiles.forEach((f) => {
      zip.file(f.path, f.content);
    });
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${devProjectName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'aether-project'}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    addLog('success', 'EXPORT', `Exported ${devFiles.length} files as ready-to-run ZIP.`);
  };

  const handleAddFile = () => {
    const idx = devFiles.length + 1;
    const newPath = `module_${idx}.js`;
    void setDevProject(devProjectName, devFramework, [
      ...devFiles,
      { path: newPath, language: 'javascript', content: `// ${newPath}\nconsole.log("${newPath} loaded");\n` },
    ]);
    setActiveDevFile(newPath);
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      {/* Top Prompt & Action Toolbar */}
      <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center gap-2.5 shrink-0 bg-[#0D1117]/75">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleGenerate(false);
          }}
          className="flex-1 min-w-[260px] flex items-center gap-2"
        >
          <div className="flex items-center bg-[#05050A] border border-white/[0.08] rounded-lg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setTargetType('web')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                targetType === 'web' ? 'bg-[#7B2CBF]/30 text-[#E2D4F8]' : 'text-[#94A3B8]'
              }`}
            >
              Web
            </button>
            <button
              type="button"
              onClick={() => setTargetType('mobile')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                targetType === 'mobile' ? 'bg-[#7B2CBF]/30 text-[#E2D4F8]' : 'text-[#94A3B8]'
              }`}
            >
              Mobile
            </button>
          </div>

          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe any app or website to generate live (e.g. 'Crypto portfolio tracker with live calculator')..."
            className="flex-1 min-w-0 bg-[#05050A] border border-white/[0.1] rounded-xl px-3.5 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#00F0FF]"
          />

          <button
            type="submit"
            disabled={generating || !prompt.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#7B2CBF] hover:bg-[#9333EA] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Sparkles className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
            <span>{generating ? 'Building...' : 'Generate App'}</span>
          </button>
        </form>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate(true)}
            title="Auto-Debugger & Self-Healing Code"
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border cursor-pointer whitespace-nowrap ${
              devConsoleErrors.length > 0
                ? 'bg-[#FFB800]/15 border-[#FFB800]/50 text-[#FFB800]'
                : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Bug className="w-3.5 h-3.5" />
            <span>Auto-Fix{devConsoleErrors.length > 0 ? ` (${devConsoleErrors.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export ZIP</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGithubModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#05050A] hover:bg-white/[0.06] border border-white/[0.08] text-[#CBD5E1] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </button>
        </div>
      </div>

      {/* Split Screen: Left File Tree + Code Editor | Right Live Interactive Preview */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0 overflow-hidden pb-14 md:pb-0">
        {/* Left: File Tree + Code Editor */}
        <div className="flex min-h-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#05050A]">
          {/* File Tree Rail */}
          <div className="w-44 shrink-0 border-r border-white/[0.08] bg-[#0D1117]/60 flex flex-col">
            <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#CBD5E1] truncate">{devProjectName}</span>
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
              {devFiles.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setActiveDevFile(file.path)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-mono text-left transition-colors cursor-pointer ${
                    activeDevFile === file.path
                      ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{file.path}</span>
                </button>
              ))}
            </div>

            {devSavedProjects.length > 0 && (
              <div className="p-2 border-t border-white/[0.06]">
                <div className="text-[10px] font-medium text-[#64748B] mb-1">Saved Builds</div>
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

          {/* Code Editor Surface */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="px-3 py-2 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-[#94A3B8]">
              <span>{currentFile?.path ?? 'No file selected'}</span>
              <span className="tabular-nums">{lineCount} lines · {currentFile?.language ?? 'text'}</span>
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
                value={currentFile?.content ?? ''}
                onChange={(e) => {
                  if (currentFile) updateDevFileContent(currentFile.path, e.target.value);
                }}
                spellCheck={false}
                className="flex-1 w-full h-full bg-[#05050A] text-[#E2E8F0] font-mono text-xs leading-[1.6] p-3 resize-none focus:outline-none overflow-auto"
              />
            </div>

            {/* Sandbox Error Diagnostics Strip */}
            {devConsoleErrors.length > 0 && (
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

        {/* Right: Live Interactive Preview */}
        <div className="flex flex-col min-h-0 bg-[#070910]">
          <div className="px-3.5 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-medium text-[#CBD5E1]">Live Preview Sandbox</span>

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
                title="AetherOS Dev Studio Live Preview"
                sandbox="allow-scripts allow-forms allow-modals"
                srcDoc={srcDoc}
                className="w-full h-full border-0 bg-white"
              />
            </div>
          </div>
        </div>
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
{`unzip ${devProjectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.zip -d ${repoName}
cd ${repoName}
git init && git add .
git commit -m "Initial build from AetherOS Dev Studio"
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
