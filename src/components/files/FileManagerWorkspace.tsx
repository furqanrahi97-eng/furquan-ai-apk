import React, { useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  Edit3,
  Eye,
  FileAudio,
  FileText,
  Film,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  MessageSquare,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import type { WorkspaceFileItem } from '../../types/os';

type FileFilter = 'all' | 'image' | 'video' | 'pdf' | 'document' | 'generated';

function classifyKind(file: File): WorkspaceFileItem['kind'] {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (
    file.type.startsWith('text/') ||
    /\.(txt|md|json|csv|ts|tsx|js|jsx|py|kt|html|css|xml|yaml|yml)$/i.test(file.name)
  ) {
    return 'document';
  }
  return 'other';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function readMediaMetadata(file: File, url: string, kind: WorkspaceFileItem['kind']) {
  if (kind === 'image') {
    return new Promise<{ width?: number; height?: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({});
      img.src = url;
    });
  }
  if (kind === 'video') {
    return new Promise<{ width?: number; height?: number; durationSec?: number }>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () =>
        resolve({
          width: video.videoWidth,
          height: video.videoHeight,
          durationSec: Number.isFinite(video.duration) ? video.duration : undefined,
        });
      video.onerror = () => resolve({});
      video.src = url;
    });
  }
  if (kind === 'audio') {
    return new Promise<{ durationSec?: number }>((resolve) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () =>
        resolve({ durationSec: Number.isFinite(audio.duration) ? audio.duration : undefined });
      audio.onerror = () => resolve({});
      audio.src = url;
    });
  }
  if (kind === 'document' && file.size <= 350_000) {
    const textPreview = await file.text().catch(() => '');
    return { textPreview };
  }
  return {};
}

export const FileManagerWorkspace: React.FC = () => {
  const {
    workspaceFiles,
    addWorkspaceFiles,
    toggleWorkspaceFileSelected,
    renameWorkspaceFile,
    removeWorkspaceFile,
    sendFilesToVideoStudio,
    setActiveTab,
    queueCommand,
    addLog,
  } = useOSStore();

  const [filter, setFilter] = useState<FileFilter>('all');
  const [search, setSearch] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const ingestFileList = async (files: File[], source: 'local' | 'directory') => {
    const mapped: WorkspaceFileItem[] = [];
    for (const file of files.slice(0, 60)) {
      const kind = classifyKind(file);
      const objectUrl = URL.createObjectURL(file);
      const meta = await readMediaMetadata(file, objectUrl, kind);
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      const folderPath = rel && rel.includes('/') ? rel.split('/').slice(0, -1).join('/') : 'Selected Files';

      mapped.push({
        id: `wf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        kind,
        folderPath,
        objectUrl,
        ...meta,
        selected: false,
        source,
        modifiedAt: file.lastModified || Date.now(),
      });
    }
    if (mapped.length > 0) {
      addWorkspaceFiles(mapped);
      setPreviewId(mapped[0].id);
      setStatusMsg(`Added ${mapped.length} user-authorized file(s).`);
      addLog('success', 'FILES', `Loaded ${mapped.length} file(s) via user picker.`);
    }
  };

  const handleBrowseFolder = async () => {
    const win = window as unknown as {
      showDirectoryPicker?: () => Promise<{
        name: string;
        values: () => AsyncIterable<{ kind: string; name: string; getFile?: () => Promise<File> }>;
      }>;
    };
    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await win.showDirectoryPicker();
        const collected: File[] = [];
        for await (const entry of dirHandle.values()) {
          if (entry.kind === 'file' && entry.getFile) {
            collected.push(await entry.getFile());
          }
          if (collected.length >= 40) break;
        }
        await ingestFileList(collected, 'directory');
        return;
      } catch {
        // User cancelled or browser blocked directory picker
      }
    }
    folderInputRef.current?.click();
  };

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspaceFiles.filter((f) => {
      const matchFilter =
        filter === 'all'
          ? true
          : filter === 'generated'
            ? f.source === 'generated'
            : f.kind === filter;
      const matchQuery =
        !q || f.name.toLowerCase().includes(q) || f.folderPath.toLowerCase().includes(q);
      return matchFilter && matchQuery;
    });
  }, [workspaceFiles, filter, search]);

  const selectedFiles = workspaceFiles.filter((f) => f.selected);
  const selectedMedia = selectedFiles.filter(
    (f) => f.kind === 'video' || f.kind === 'image' || f.kind === 'audio'
  );
  const previewFile =
    workspaceFiles.find((f) => f.id === previewId) ?? filteredFiles[0] ?? null;

  const handleExportFile = (file: WorkspaceFileItem) => {
    if (!file.objectUrl && !file.textPreview) return;
    const url =
      file.objectUrl ??
      URL.createObjectURL(new Blob([file.textPreview ?? ''], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    if (!file.objectUrl) URL.revokeObjectURL(url);
    addLog('success', 'FILES', `Exported "${file.name}".`);
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">Secure File Manager &amp; Media Workspace</h1>
          <p className="text-xs text-[#94A3B8]">
            Android Scoped Storage &amp; SAF compliant — browse authorized folders, preview media/PDFs, rename, and send clips to Video Studio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBrowseFolder()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-xs text-[#F8FAFC] cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#00F0FF]" />
            <span>Browse Folder</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] text-[#05050A] text-xs font-semibold cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Pick Files / Media</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*,application/pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.py,.kt,.html,.css"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) void ingestFileList(files, 'local');
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) void ingestFileList(files, 'directory');
              e.target.value = '';
            }}
            className="hidden"
          />
        </div>
      </div>

      {/* Filter Bar & Selection Actions */}
      <div className="px-5 py-2.5 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3 shrink-0 bg-[#05050A]/40">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'image', label: 'Images' },
              { id: 'video', label: 'Videos' },
              { id: 'pdf', label: 'PDFs' },
              { id: 'document', label: 'Docs' },
              { id: 'generated', label: 'Generated Exports' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files..."
              className="bg-[#05050A] border border-white/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
            />
          </div>

          {selectedMedia.length > 0 && (
            <button
              type="button"
              onClick={() => sendFilesToVideoStudio(selectedMedia)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00FF88]/15 border border-[#00FF88]/40 text-[#00FF88] text-xs font-semibold cursor-pointer"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Create Video ({selectedMedia.length})</span>
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="px-5 py-1.5 bg-[#00F0FF]/8 border-b border-[#00F0FF]/20 text-[11px] font-mono text-[#00F0FF]">
          {statusMsg}
        </div>
      )}

      {/* Main Split View: File List + Inline Preview Pane */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden pb-16 md:pb-0">
        <div className="lg:col-span-6 border-r border-white/[0.08] overflow-y-auto p-4 space-y-2">
          {filteredFiles.length === 0 ? (
            <div className="cyber-panel rounded-2xl p-8 text-center space-y-2.5 mt-4">
              <FolderOpen className="w-8 h-8 text-[#00F0FF] mx-auto opacity-80" />
              <h2 className="text-sm font-semibold text-[#F8FAFC]">No Files Loaded Yet</h2>
              <p className="text-xs text-[#94A3B8] max-w-sm mx-auto">
                Tap <strong>Pick Files / Media</strong> or <strong>Browse Folder</strong> to open images, videos, PDFs, or documents from your device safely. Generated videos also appear here.
              </p>
            </div>
          ) : (
            filteredFiles.map((file) => {
              const isPreviewing = previewFile?.id === file.id;
              return (
                <div
                  key={file.id}
                  className={`p-3 rounded-xl border transition-colors flex items-center justify-between gap-2.5 ${
                    isPreviewing
                      ? 'bg-[#00F0FF]/10 border-[#00F0FF]/45'
                      : 'bg-[#05050A]/75 border-white/[0.07] hover:border-white/[0.16]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleWorkspaceFileSelected(file.id)}
                    aria-label={`Select ${file.name}`}
                    className="text-[#00F0FF] shrink-0 cursor-pointer"
                  >
                    {file.selected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-[#64748B]" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewId(file.id)}
                    className="flex-1 min-w-0 text-left flex items-center gap-2.5 cursor-pointer"
                  >
                    {file.kind === 'image' ? (
                      <ImageIcon className="w-4 h-4 text-[#00FF88] shrink-0" />
                    ) : file.kind === 'video' ? (
                      <Film className="w-4 h-4 text-[#00F0FF] shrink-0" />
                    ) : file.kind === 'audio' ? (
                      <FileAudio className="w-4 h-4 text-[#C084FC] shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-[#FFB800] shrink-0" />
                    )}

                    <div className="min-w-0 flex-1">
                      {renamingId === file.id ? (
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              renameWorkspaceFile(file.id, renameDraft);
                              setRenamingId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingId(null);
                            }
                          }}
                          onBlur={() => {
                            renameWorkspaceFile(file.id, renameDraft);
                            setRenamingId(null);
                          }}
                          autoFocus
                          className="w-full bg-[#0D1117] border border-[#00F0FF] rounded px-1.5 py-0.5 text-xs text-[#F8FAFC]"
                        />
                      ) : (
                        <div className="text-xs font-semibold text-[#F8FAFC] truncate">{file.name}</div>
                      )}
                      <div className="text-[11px] font-mono text-[#94A3B8] truncate">
                        {formatBytes(file.size)} · {file.folderPath}
                        {file.durationSec ? ` · ${file.durationSec.toFixed(1)}s` : ''}
                        {file.width && file.height ? ` · ${file.width}x${file.height}` : ''}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(file.id);
                        setRenameDraft(file.name);
                      }}
                      title="Rename item"
                      className="p-1.5 text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportFile(file)}
                      title="Download / Export"
                      className="p-1.5 text-[#94A3B8] hover:text-[#00FF88] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeWorkspaceFile(file.id)}
                      title="Remove from workspace"
                      className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Column: Live Media & Document Preview */}
        <div className="lg:col-span-6 overflow-y-auto p-5">
          {previewFile ? (
            <div className="cyber-panel rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] truncate">{previewFile.name}</h2>
                  <p className="text-[11px] font-mono text-[#94A3B8]">
                    {previewFile.mimeType} · {formatBytes(previewFile.size)} · {previewFile.source}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(previewFile.kind === 'video' || previewFile.kind === 'image' || previewFile.kind === 'audio') && (
                    <button
                      type="button"
                      onClick={() => sendFilesToVideoStudio([previewFile])}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/15 border border-[#00F0FF]/40 text-[#00F0FF] text-xs font-semibold cursor-pointer"
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Use in Video Studio</span>
                    </button>
                  )}

                  {previewFile.textPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('command');
                        queueCommand(
                          `Read and summarize "${previewFile.name}":\n\n${previewFile.textPreview?.slice(0, 6000)}`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00FF88]/15 border border-[#00FF88]/40 text-[#00FF88] text-xs font-semibold cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Read with AI</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-[#05050A] border border-white/[0.08] overflow-hidden min-h-[260px] flex items-center justify-center">
                {previewFile.kind === 'image' && previewFile.objectUrl && (
                  <img
                    src={previewFile.objectUrl}
                    alt={previewFile.name}
                    className="max-h-[420px] w-full object-contain"
                  />
                )}
                {previewFile.kind === 'video' && previewFile.objectUrl && (
                  <video
                    src={previewFile.objectUrl}
                    controls
                    className="max-h-[420px] w-full bg-black"
                  />
                )}
                {previewFile.kind === 'audio' && previewFile.objectUrl && (
                  <div className="p-6 w-full text-center space-y-3">
                    <FileAudio className="w-10 h-10 text-[#C084FC] mx-auto" />
                    <audio src={previewFile.objectUrl} controls className="w-full" />
                  </div>
                )}
                {previewFile.kind === 'pdf' && previewFile.objectUrl && (
                  <iframe
                    src={previewFile.objectUrl}
                    title={previewFile.name}
                    className="w-full h-[420px] bg-white"
                  />
                )}
                {previewFile.kind === 'document' && (
                  <pre className="w-full max-h-[420px] overflow-auto p-4 text-xs font-mono text-[#CBD5E1] whitespace-pre-wrap">
                    {previewFile.textPreview || 'Document preview unavailable (file larger than 350 KB).'}
                  </pre>
                )}
                {previewFile.kind === 'other' && (
                  <div className="p-8 text-center text-xs text-[#94A3B8] space-y-2">
                    <Eye className="w-7 h-7 mx-auto text-[#64748B]" />
                    <p>Binary file format. Use Export to download or share.</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="cyber-panel rounded-2xl p-10 text-center text-xs text-[#94A3B8]">
              Select any file on the left to preview images, play videos, inspect PDFs, or read documents with FURQUAN AI.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
