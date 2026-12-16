import React, { useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  MoveRight,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { DevFile } from '../../types/os';

interface ProjectExplorerProps {
  projectName: string;
  files: DevFile[];
  activePath: string;
  onSelectFile: (path: string) => void;
  onCreateFile: (path: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onRenameOrMoveFile: (oldPath: string, newPath: string) => void;
  onDeleteFile: (path: string) => void;
  onImportFiles: (files: DevFile[], label: string) => void;
  onExportZip: () => void;
}

interface TreeNode {
  name: string;
  fullPath: string;
  isFolder: boolean;
  children: TreeNode[];
  file?: DevFile;
}

function buildFileTree(files: DevFile[], searchQuery: string): TreeNode[] {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q ? files.filter((f) => f.path.toLowerCase().includes(q)) : files;

  const root: TreeNode = { name: '', fullPath: '', isFolder: true, children: [] };

  for (const file of filtered) {
    const parts = file.path.split('/').filter(Boolean);
    let current = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      const curPath = parts.slice(0, i + 1).join('/');
      let child = current.children.find((c) => c.name === part && c.isFolder === !isLast);
      if (!child) {
        child = {
          name: part,
          fullPath: curPath,
          isFolder: !isLast,
          children: [],
          file: isLast ? file : undefined,
        };
        current.children.push(child);
      }
      current = child;
    }
  }

  const sortTree = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => {
        if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .map((n) => ({ ...n, children: sortTree(n.children) }));

  return sortTree(root.children);
}

const IMPORT_TEXT_RE = /\.(html?|css|scss|js|mjs|jsx|ts|tsx|json|md|txt|py|kt|kts|java|xml|gradle|ya?ml|sh)$/i;

function guessLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? 'text';
  const map: Record<string, string> = {
    html: 'html',
    htm: 'html',
    css: 'css',
    js: 'javascript',
    mjs: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    json: 'json',
    py: 'python',
    kt: 'kotlin',
    kts: 'kotlin',
    java: 'java',
    md: 'markdown',
    xml: 'xml',
  };
  return map[ext] ?? ext;
}

export const ProjectExplorer: React.FC<ProjectExplorerProps> = ({
  projectName,
  files,
  activePath,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameOrMoveFile,
  onDeleteFile,
  onImportFiles,
  onExportZip,
}) => {
  const [search, setSearch] = useState('');
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [modalMode, setModalMode] = useState<
    | null
    | { type: 'new-file'; value: string }
    | { type: 'new-folder'; value: string }
    | { type: 'rename'; oldPath: string; value: string }
    | { type: 'delete'; path: string }
  >(null);

  const zipInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  const tree = useMemo(() => buildFileTree(files, search), [files, search]);

  const toggleFolder = (folderPath: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const handleZipUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const zip = await JSZip.loadAsync(file);
    const extracted: DevFile[] = [];
    const entries = Object.values(zip.files).filter((z) => !z.dir && IMPORT_TEXT_RE.test(z.name)).slice(0, 80);
    for (const entry of entries) {
      const content = await entry.async('string');
      // Strip single leading root folder if ZIP wraps files cleanly
      extracted.push({
        path: entry.name.replace(/^\/+/, ''),
        language: guessLanguage(entry.name),
        content,
      });
    }
    if (extracted.length > 0) {
      onImportFiles(extracted, file.name.replace(/\.zip$/i, ''));
    }
  };

  const handleMultiFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    const imported: DevFile[] = [];
    for (const f of Array.from(list).slice(0, 60)) {
      if (!IMPORT_TEXT_RE.test(f.name) && f.size > 200_000) continue;
      const content = await f.text();
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      imported.push({
        path: rel.replace(/^\/+/, ''),
        language: guessLanguage(f.name),
        content,
      });
    }
    e.target.value = '';
    if (imported.length > 0) {
      onImportFiles(imported, 'Imported Project');
    }
  };

  const renderNode = (node: TreeNode, depth: number) => {
    if (node.isFolder) {
      const collapsed = collapsedFolders.has(node.fullPath) && !search.trim();
      return (
        <div key={`dir:${node.fullPath}`}>
          <button
            type="button"
            onClick={() => toggleFolder(node.fullPath)}
            style={{ paddingLeft: `${depth * 12 + 8}px` }}
            className="w-full flex items-center gap-1.5 py-1 pr-2 rounded-md text-[11px] font-mono text-[#CBD5E1] hover:bg-white/[0.04] cursor-pointer text-left"
          >
            {collapsed ? (
              <ChevronRight className="w-3 h-3 text-[#64748B] shrink-0" />
            ) : (
              <ChevronDown className="w-3 h-3 text-[#64748B] shrink-0" />
            )}
            {collapsed ? (
              <Folder className="w-3.5 h-3.5 text-[#0088FF] shrink-0" />
            ) : (
              <FolderOpen className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
            )}
            <span className="truncate">{node.name}</span>
          </button>
          {!collapsed && node.children.map((c) => renderNode(c, depth + 1))}
        </div>
      );
    }

    const isSelected = node.fullPath === activePath;
    return (
      <div
        key={`file:${node.fullPath}`}
        style={{ paddingLeft: `${depth * 12 + 12}px` }}
        className={`group flex items-center justify-between gap-1 py-1 pr-1.5 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
          isSelected
            ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
            : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
        }`}
        onClick={() => onSelectFile(node.fullPath)}
        title={node.fullPath}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <FileCode2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{node.name}</span>
        </span>
        <span className="hidden group-hover:flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Rename or move file"
            onClick={(e) => {
              e.stopPropagation();
              setModalMode({ type: 'rename', oldPath: node.fullPath, value: node.fullPath });
            }}
            className="p-0.5 text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
          >
            <Edit3 className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Delete file"
            onClick={(e) => {
              e.stopPropagation();
              setModalMode({ type: 'delete', path: node.fullPath });
            }}
            className="p-0.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </span>
      </div>
    );
  };

  return (
    <div className="h-full flex flex-col bg-[#080B12] border-r border-white/[0.08] min-h-0">
      {/* Header & Actions */}
      <div className="px-3 py-2.5 border-b border-white/[0.06] flex items-center justify-between gap-1.5 shrink-0">
        <span className="text-[11px] font-semibold text-[#F8FAFC] truncate" title={projectName}>
          {projectName}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setModalMode({ type: 'new-file', value: 'src/newFile.js' })}
            title="New File"
            className="p-1 rounded text-[#94A3B8] hover:text-[#00F0FF] hover:bg-white/[0.05] cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setModalMode({ type: 'new-folder', value: 'src/components' })}
            title="New Folder"
            className="p-1 rounded text-[#94A3B8] hover:text-[#00F0FF] hover:bg-white/[0.05] cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            title="Extract ZIP into Workspace"
            className="p-1 rounded text-[#94A3B8] hover:text-[#00FF88] hover:bg-white/[0.05] cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => filesInputRef.current?.click()}
            title="Import Files"
            className="p-1 rounded text-[#94A3B8] hover:text-[#00F0FF] hover:bg-white/[0.05] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onExportZip}
            title="Export Project ZIP"
            className="p-1 rounded text-[#94A3B8] hover:text-[#00F0FF] hover:bg-white/[0.05] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>

        <input ref={zipInputRef} type="file" accept=".zip" onChange={handleZipUpload} className="hidden" />
        <input ref={filesInputRef} type="file" multiple onChange={handleMultiFileImport} className="hidden" />
      </div>

      {/* Search Files */}
      <div className="px-2 py-1.5 border-b border-white/[0.05] shrink-0">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#05050A] border border-white/[0.07]">
          <Search className="w-3 h-3 text-[#64748B] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search files..."
            className="w-full bg-transparent text-[11px] text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none"
          />
        </div>
      </div>

      {/* Tree */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {tree.length === 0 ? (
          <div className="px-2 py-4 text-[11px] text-[#64748B] text-center">No matching files</div>
        ) : (
          tree.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Modal for Create / Rename / Move / Confirm Delete */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setModalMode(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl cyber-glass p-5 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            {modalMode.type === 'delete' ? (
              <>
                <h4 className="text-sm font-semibold text-[#F8FAFC]">Delete File?</h4>
                <p className="text-xs text-[#94A3B8]">
                  Confirm deletion of <span className="font-mono text-[#FDA4AF]">{modalMode.path}</span> from the workspace.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="px-3 py-1.5 rounded-lg text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteFile(modalMode.path);
                      setModalMode(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#FF2A5F] text-white text-xs font-semibold cursor-pointer"
                  >
                    Delete File
                  </button>
                </div>
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleaned = modalMode.value.trim().replace(/^\/+/, '');
                  if (!cleaned || cleaned.includes('..')) return;
                  if (modalMode.type === 'new-file') onCreateFile(cleaned);
                  else if (modalMode.type === 'new-folder') onCreateFolder(cleaned);
                  else if (modalMode.type === 'rename') onRenameOrMoveFile(modalMode.oldPath, cleaned);
                  setModalMode(null);
                }}
                className="space-y-3"
              >
                <h4 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  {modalMode.type === 'rename' && <MoveRight className="w-4 h-4 text-[#00F0FF]" />}
                  <span>
                    {modalMode.type === 'new-file'
                      ? 'Create New File'
                      : modalMode.type === 'new-folder'
                        ? 'Create New Folder'
                        : 'Rename / Move File'}
                  </span>
                </h4>
                <input
                  type="text"
                  autoFocus
                  value={modalMode.value}
                  onChange={(e) => setModalMode({ ...modalMode, value: e.target.value })}
                  className="w-full bg-[#05050A] border border-white/[0.12] rounded-xl px-3 py-2 text-xs font-mono text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="px-3 py-1.5 rounded-lg text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    Confirm
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
