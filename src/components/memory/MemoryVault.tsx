import React, { useRef, useState } from 'react';
import {
  Database,
  Download,
  FileUp,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import type { MemoryItem, PersonaId } from '../../types/os';

const CATEGORIES: Array<MemoryItem['category'] | 'all'> = [
  'all',
  'preference',
  'coding',
  'contact',
  'project',
  'document',
  'mission',
];

const PERSONA_CARDS: Array<{ id: PersonaId; title: string; style: string }> = [
  { id: 'jarvis', title: 'JARVIS', style: 'Calm personal OS · English / Hinglish' },
  { id: 'boss', title: 'Boss Assistant', style: 'Executive brevity · Action lists' },
  { id: 'coder', title: 'Strict Coder', style: 'Principal architect · Zero fluff' },
  { id: 'tutor', title: 'Friendly Tutor', style: 'Patient mentor · Step-by-step' },
];

export const MemoryVault: React.FC = () => {
  const {
    memories,
    addMemory,
    deleteMemory,
    persona,
    setPersona,
    addLog,
    createAbortController,
    recordUsage,
    cloudUser,
  } = useOSStore();

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<MemoryItem['category'] | 'all'>('all');

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<MemoryItem['category']>('preference');
  const [content, setContent] = useState('');

  // Document & Media Analyzer state
  const [docLoading, setDocLoading] = useState(false);
  const [docSummary, setDocSummary] = useState('');
  const [docName, setDocName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = memories.filter((m) => {
    const matchCat = catFilter === 'all' || m.category === catFilter;
    const q = search.toLowerCase();
    const matchText =
      !q ||
      m.title.toLowerCase().includes(q) ||
      m.content.toLowerCase().includes(q) ||
      m.tags.some((t) => t.toLowerCase().includes(q));
    return matchCat && matchText;
  });

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    await addMemory({
      category,
      title: title.trim(),
      content: content.trim(),
      tags: [category, 'manual'],
    });
    setTitle('');
    setContent('');
  };

  const handleAnalyzeFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      addLog('error', 'MEDIA', 'File exceeds 12MB size limit.');
      return;
    }

    setDocName(file.name);
    setDocLoading(true);
    setDocSummary('');

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result ?? '');
        const ctrl = createAbortController();
        addLog('agent', 'MEDIA', `Analyzing "${file.name}" (${file.type || 'document'}) with Gemini...`);
        const res = await apiClient.analyzeVision(
          {
            imageBase64: dataUrl,
            mimeType: file.type || 'application/pdf',
            prompt: `Analyze "${file.name}". Extract structured key facts, text highlights, and a concise actionable summary.`,
          },
          ctrl.signal
        );
        setDocSummary(res.analysis);
        addLog('success', 'MEDIA', `Completed analysis of "${file.name}" (${res.latencyMs}ms).`);
        await recordUsage({
          provider: 'Google Gemini (Built-in)',
          model: res.modelUsed,
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          totalTokens: res.usage.totalTokens,
          estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
          feature: 'Document & Media Analyzer',
        });
      } catch (err) {
        setDocSummary(err instanceof Error ? err.message : 'Unable to analyze document.');
        addLog('error', 'MEDIA', 'Document analysis failed.');
      } finally {
        setDocLoading(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleExportVault = () => {
    const blob = new Blob([JSON.stringify(memories, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `furquan-ai-memory-vault-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addLog('info', 'MEMORY', 'Exported local IndexedDB Memory Vault JSON backup.');
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">Long-Term Memory Vault &amp; Media Analyzer</h1>
          <p className="text-xs text-[#94A3B8]">
            {cloudUser
              ? `Synced to Firebase Cloud (${cloudUser.email}) + cached offline in IndexedDB. Injected into FURQUAN AI reasoning context.`
              : 'Stored locally in IndexedDB (sign in with Google in header for cross-device Firebase sync). Automatically injected into FURQUAN AI context.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportVault}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1117] border border-white/[0.1] hover:border-[#00F0FF]/45 text-xs text-[#F8FAFC] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
          <span>Export Backup</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6 space-y-5">
        {/* Custom AI Persona Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {PERSONA_CARDS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPersona(p.id)}
              className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                persona === p.id
                  ? 'bg-[#00F0FF]/12 border-[#00F0FF]/45'
                  : 'cyber-panel hover:border-white/20'
              }`}
            >
              <div className="text-xs font-semibold text-[#F8FAFC]">{p.title}</div>
              <div className="text-[11px] text-[#94A3B8] mt-0.5">{p.style}</div>
            </button>
          ))}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 cols: IndexedDB Knowledge Base */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search preferences, coding style, contacts, projects..."
                  className="w-full bg-[#0D1117] border border-white/[0.08] rounded-xl pl-8 pr-3 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
              </div>

              <div className="flex items-center gap-1 bg-[#05050A] p-1 rounded-xl border border-white/[0.08] overflow-x-auto">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCatFilter(c)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] capitalize cursor-pointer whitespace-nowrap ${
                      catFilter === c
                        ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {filtered.length === 0 ? (
                <div className="cyber-panel rounded-2xl p-8 text-center text-xs text-[#94A3B8]">
                  No memories match your filter. Add a new memory record on the right.
                </div>
              ) : (
                filtered.map((mem) => (
                  <article
                    key={mem.id}
                    className="cyber-panel rounded-2xl p-4 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[#F8FAFC]">{mem.title}</span>
                        <span className="text-[#64748B]" aria-hidden="true">·</span>
                        <span className="text-[#00F0FF] capitalize">{mem.category}</span>
                        <span className="text-[#64748B]" aria-hidden="true">·</span>
                        <span className="text-[#64748B] font-mono tabular-nums text-[11px]">
                          {new Date(mem.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs text-[#CBD5E1] mt-1.5 leading-relaxed whitespace-pre-wrap">
                        {mem.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteMemory(mem.id)}
                      title="Delete memory"
                      className="p-1.5 text-[#64748B] hover:text-[#FF2A5F] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </article>
                ))
              )}
            </div>
          </div>

          {/* Right Col: Add Memory + Document/Media Analyzer */}
          <div className="space-y-5">
            <form onSubmit={(e) => void handleAddMemory(e)} className="cyber-panel rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#00F0FF]" />
                <span>Store New Memory</span>
              </h2>

              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Memory title"
                className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC]"
              />

              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
                className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="preference">Preference</option>
                <option value="coding">Coding Style</option>
                <option value="contact">Contact Context</option>
                <option value="project">Project Fact</option>
                <option value="document">Document Note</option>
              </select>

              <textarea
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="What should FURQUAN AI remember across sessions?"
                className="w-full bg-[#05050A] border border-white/[0.08] rounded-xl p-3 text-xs text-[#F8FAFC]"
              />

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{cloudUser ? 'Save to Local + Cloud Vault' : 'Save to IndexedDB'}</span>
              </button>
            </form>

            <section className="cyber-panel rounded-2xl p-4 space-y-3">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <FileUp className="w-4 h-4 text-[#C084FC]" />
                <span>Document &amp; Media Analyzer</span>
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Upload PDFs, images, or audio clips to extract text and summarize directly into your vault.
              </p>

              <button
                type="button"
                disabled={docLoading}
                onClick={() => fileRef.current?.click()}
                className="w-full py-3 rounded-xl border border-dashed border-[#7B2CBF]/55 bg-[#7B2CBF]/10 hover:bg-[#7B2CBF]/20 text-xs font-medium text-[#E2D4F8] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className={`w-4 h-4 ${docLoading ? 'animate-spin' : ''}`} />
                <span>{docLoading ? `Analyzing ${docName}...` : 'Upload PDF, Image, or Audio'}</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/*,audio/*"
                onChange={handleAnalyzeFile}
                className="hidden"
              />

              {docSummary && (
                <div className="space-y-2">
                  <div className="p-3 rounded-xl bg-[#05050A] border border-white/[0.08] text-xs text-[#CBD5E1] whitespace-pre-wrap max-h-48 overflow-y-auto">
                    {docSummary}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void addMemory({
                        category: 'document',
                        title: `Summary: ${docName}`,
                        content: docSummary,
                        tags: ['document', 'media-analyzer'],
                      })
                    }
                    className="w-full py-1.5 rounded-lg bg-[#00FF88]/15 border border-[#00FF88]/35 text-[#00FF88] text-xs font-semibold cursor-pointer"
                  >
                    Save Summary to Memory Vault
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
