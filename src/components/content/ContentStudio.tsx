import React, { useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Download,
  Film,
  Hash,
  Image as ImageIcon,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import type { ContentProject } from '../../types/os';

export const ContentStudio: React.FC = () => {
  const {
    contentProjects,
    saveContentProject,
    updateContentProjectStatus,
    deleteContentProject,
    recordUsage,
    addLog,
    setSubAgent,
    createAbortController,
    ttsVoiceName,
  } = useOSStore();

  const [topic, setTopic] = useState('');
  const [format, setFormat] = useState<'shorts' | 'reels' | 'youtube' | 'post'>('shorts');
  const [language, setLanguage] = useState<'hinglish' | 'hindi' | 'english'>('hinglish');
  const [tone, setTone] = useState('energetic');
  const [durationSec, setDurationSec] = useState(45);
  const [scheduledDate, setScheduledDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [generating, setGenerating] = useState(false);
  const [activeProject, setActiveProject] = useState<ContentProject | null>(contentProjects[0] ?? null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [speakingVoiceover, setSpeakingVoiceover] = useState(false);

  const copyField = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const playVoiceover = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = language === 'hindi' ? 'hi-IN' : language === 'hinglish' ? 'en-IN' : 'en-US';
    if (ttsVoiceName) {
      const match = window.speechSynthesis.getVoices().find((v) => v.name === ttsVoiceName);
      if (match) utter.voice = match;
    }
    utter.onstart = () => setSpeakingVoiceover(true);
    utter.onend = () => setSpeakingVoiceover(false);
    utter.onerror = () => setSpeakingVoiceover(false);
    window.speechSynthesis.speak(utter);
  };

  const stopVoiceover = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingVoiceover(false);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || generating) return;

    setGenerating(true);
    setSubAgent('content_creator', 'working', `Creating ${format} package: ${topic.slice(0, 36)}`);
    addLog('agent', 'CONTENT', `Generating ${format} (${language}) content package for "${topic}"`);

    try {
      const ctrl = createAbortController();
      const res = await apiClient.generateContentPackage(
        { topic: topic.trim(), format, language, tone, durationSec },
        ctrl.signal
      );

      const now = Date.now();
      const project: ContentProject = {
        id: `cnt_${now}`,
        title: res.title || topic.trim(),
        format,
        language,
        topic: topic.trim(),
        hook: res.hook,
        script: res.script,
        voiceoverText: res.voiceoverText,
        videoPrompt: res.videoPrompt,
        imagePrompt: res.imagePrompt,
        caption: res.caption,
        hashtags: Array.isArray(res.hashtags) ? res.hashtags : [],
        scheduledDate,
        approvalStatus: 'draft',
        createdAt: now,
        updatedAt: now,
      };

      await saveContentProject(project);
      setActiveProject(project);
      setTopic('');
      setSubAgent('content_creator', 'done', `Saved "${project.title}" (Draft)`);
      addLog('success', 'CONTENT', `Generated "${project.title}" in ${res.latencyMs}ms. Awaiting approval.`);

      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: 'AI Content Studio',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Content generation failed';
      addLog('error', 'CONTENT', msg);
      setSubAgent('content_creator', 'error', msg);
    } finally {
      setGenerating(false);
    }
  };

  const exportProjectMarkdown = (proj: ContentProject) => {
    const md = [
      `# ${proj.title}`,
      `Format: ${proj.format.toUpperCase()} | Language: ${proj.language} | Scheduled: ${proj.scheduledDate} | Status: ${proj.approvalStatus.toUpperCase()}`,
      '',
      `## Hook (0-3s)`,
      proj.hook,
      '',
      `## Full Script`,
      proj.script,
      '',
      `## Voiceover Narration`,
      proj.voiceoverText,
      '',
      `## AI Video Prompt`,
      proj.videoPrompt,
      '',
      `## AI Thumbnail / Image Prompt`,
      proj.imagePrompt,
      '',
      `## Caption`,
      proj.caption,
      '',
      `## Hashtags`,
      proj.hashtags.join(' '),
    ].join('\n');

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'content-pack'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    void updateContentProjectStatus(proj.id, 'exported');
    setActiveProject({ ...proj, approvalStatus: 'exported' });
  };

  const displayedProject =
    contentProjects.find((p) => p.id === activeProject?.id) ?? activeProject ?? contentProjects[0] ?? null;

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">AI Content Studio</h1>
          <p className="text-xs text-[#94A3B8]">
            Generate Shorts/Reels scripts, voiceover TTS, visual prompts, captions, and schedule with mandatory user approval.
          </p>
        </div>
        <span className="text-xs font-mono text-[#00F0FF] tabular-nums">
          {contentProjects.length} saved project{contentProjects.length === 1 ? '' : 's'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 max-w-6xl">
          {/* Left Column: Generator Form + Content Calendar */}
          <div className="xl:col-span-5 space-y-5">
            <form onSubmit={handleGenerate} className="cyber-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                <Film className="w-4 h-4 text-[#00F0FF]" />
                <span>Create New Content Package</span>
              </div>

              <textarea
                rows={3}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Topic idea (e.g. 'Top 5 Android 16 hidden AI features every developer should try in 2026')..."
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'shorts' | 'reels' | 'youtube' | 'post')}
                  aria-label="Content format"
                  className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="shorts">YouTube Shorts</option>
                  <option value="reels">Instagram Reels</option>
                  <option value="youtube">YouTube Video</option>
                  <option value="post">Social Post</option>
                </select>

                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'hinglish' | 'hindi' | 'english')}
                  aria-label="Content language"
                  className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="hinglish">Hinglish</option>
                  <option value="hindi">Hindi (हिंदी)</option>
                  <option value="english">English</option>
                </select>

                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  aria-label="Content tone"
                  className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
                >
                  <option value="energetic">Energetic &amp; Punchy</option>
                  <option value="educational">Educational &amp; Clear</option>
                  <option value="cinematic">Cinematic Storytelling</option>
                  <option value="analytical">Tech Deep-Dive</option>
                </select>

                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  aria-label="Scheduled publish date"
                  className="bg-[#05050A] border border-white/[0.1] rounded-lg px-2.5 py-2 text-xs font-mono text-[#F8FAFC]"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                  Duration: ~{durationSec}s
                  <input
                    type="range"
                    min={15}
                    max={180}
                    step={15}
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value))}
                    className="w-28 ml-2 accent-[#00F0FF] align-middle"
                  />
                </label>

                <button
                  type="submit"
                  disabled={generating || !topic.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                  <span>{generating ? 'Generating...' : 'Generate Package'}</span>
                </button>
              </div>
            </form>

            {/* Content Calendar & Organizer */}
            <section className="cyber-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#00F0FF]" />
                  <span>Content Calendar &amp; Organizer</span>
                </h2>
                <span className="text-[11px] text-[#94A3B8]">Approval required before publish</span>
              </div>

              {contentProjects.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4 text-center">
                  No scripts scheduled yet. Generate your first Shorts/Reels package above.
                </p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {contentProjects.map((proj) => {
                    const isSelected = displayedProject?.id === proj.id;
                    return (
                      <div
                        key={proj.id}
                        className={`p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#00F0FF]/10 border-[#00F0FF]/45'
                            : 'bg-[#05050A]/75 border-white/[0.07] hover:border-white/[0.16]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveProject(proj)}
                          className="flex-1 text-left min-w-0 cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-[#F8FAFC] truncate">{proj.title}</div>
                          <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                            {proj.scheduledDate} · {proj.format.toUpperCase()} ·{' '}
                            <span
                              className={
                                proj.approvalStatus === 'approved' || proj.approvalStatus === 'exported'
                                  ? 'text-[#00FF88]'
                                  : 'text-[#FFB800]'
                              }
                            >
                              {proj.approvalStatus}
                            </span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteContentProject(proj.id)}
                          title="Delete project"
                          className="p-1.5 text-[#64748B] hover:text-[#FF2A5F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Active Project Preview + TTS + Approval Gate */}
          <div className="xl:col-span-7">
            {displayedProject ? (
              <div className="cyber-panel rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
                  <div>
                    <h2 className="text-sm font-semibold text-[#F8FAFC]">{displayedProject.title}</h2>
                    <div className="text-[11px] font-mono text-[#94A3B8] mt-0.5">
                      {displayedProject.format.toUpperCase()} · {displayedProject.language} · Scheduled{' '}
                      {displayedProject.scheduledDate}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {displayedProject.approvalStatus === 'draft' ? (
                      <button
                        type="button"
                        onClick={() => void updateContentProjectStatus(displayedProject.id, 'approved')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00FF88]/15 hover:bg-[#00FF88]/25 border border-[#00FF88]/45 text-[#00FF88] text-xs font-semibold cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Approve for Publishing</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-mono text-[#00FF88]">
                        <Check className="w-3.5 h-3.5" />
                        <span>{displayedProject.approvalStatus.toUpperCase()}</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => exportProjectMarkdown(displayedProject)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00F0FF]/12 hover:bg-[#00F0FF]/20 border border-[#00F0FF]/35 text-[#00F0FF] text-xs font-medium cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export .md</span>
                    </button>
                  </div>
                </div>

                {/* Hook */}
                <div className="p-3.5 rounded-xl bg-[#00F0FF]/[0.06] border border-[#00F0FF]/30 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#00F0FF]">
                    <span>0–3s Opening Hook</span>
                    <button
                      type="button"
                      onClick={() => copyField('hook', displayedProject.hook)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#CBD5E1] hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'hook' ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'hook' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#F8FAFC] leading-relaxed">{displayedProject.hook}</p>
                </div>

                {/* Full Script */}
                <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                    <span>Scene-by-Scene Script</span>
                    <button
                      type="button"
                      onClick={() => copyField('script', displayedProject.script)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                    >
                      {copiedKey === 'script' ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'script' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                    {displayedProject.script}
                  </p>
                </div>

                {/* Voiceover + Live TTS Player */}
                <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F8FAFC]">Voiceover Narration (TTS Preview)</span>
                    <div className="flex items-center gap-1.5">
                      {speakingVoiceover ? (
                        <button
                          type="button"
                          onClick={stopVoiceover}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF2A5F]/15 border border-[#FF2A5F]/40 text-[#FDA4AF] text-[11px] cursor-pointer"
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => playVoiceover(displayedProject.voiceoverText)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/35 text-[#00F0FF] text-[11px] cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" />
                          <span>Preview Voice</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => copyField('vo', displayedProject.voiceoverText)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                      >
                        {copiedKey === 'vo' ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'vo' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">{displayedProject.voiceoverText}</p>
                </div>

                {/* Visual Prompts */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                      <span className="inline-flex items-center gap-1.5">
                        <Film className="w-3.5 h-3.5 text-[#00F0FF]" />
                        AI Video Prompt
                      </span>
                      <button
                        type="button"
                        onClick={() => copyField('vid', displayedProject.videoPrompt)}
                        className="text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                      >
                        {copiedKey === 'vid' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">{displayedProject.videoPrompt}</p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                      <span className="inline-flex items-center gap-1.5">
                        <ImageIcon className="w-3.5 h-3.5 text-[#00FF88]" />
                        Thumbnail / Image Prompt
                      </span>
                      <button
                        type="button"
                        onClick={() => copyField('img', displayedProject.imagePrompt)}
                        className="text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                      >
                        {copiedKey === 'img' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">{displayedProject.imagePrompt}</p>
                  </div>
                </div>

                {/* Caption & Hashtags */}
                <div className="p-3.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                    <span className="inline-flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-[#00F0FF]" />
                      Caption &amp; Hashtags
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyField('cap', `${displayedProject.caption}\n\n${displayedProject.hashtags.join(' ')}`)
                      }
                      className="text-[11px] text-[#94A3B8] hover:text-[#00F0FF] cursor-pointer"
                    >
                      {copiedKey === 'cap' ? 'Copied' : 'Copy all'}
                    </button>
                  </div>
                  <p className="text-xs text-[#CBD5E1]">{displayedProject.caption}</p>
                  <div className="text-xs font-mono text-[#00F0FF] leading-relaxed">
                    {displayedProject.hashtags.join(' ')}
                  </div>
                </div>
              </div>
            ) : (
              <div className="cyber-panel rounded-2xl p-10 text-center space-y-2">
                <Film className="w-8 h-8 text-[#00F0FF] mx-auto opacity-75" />
                <h2 className="text-sm font-semibold text-[#F8FAFC]">Content Workspace Ready</h2>
                <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
                  Enter a topic on the left to generate a complete Shorts, Reels, or YouTube script package with voiceover preview, AI prompts, and publishing approval tracking.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
