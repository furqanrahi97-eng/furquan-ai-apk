import React, { useState } from 'react';
import {
  Bot,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Globe,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import type { ChatSource, SubAgentRole, SwarmStepOutput } from '../../types/os';

type SwarmSubTab = 'swarm' | 'research' | 'automation';

const AGENT_PIPELINE: Array<{ role: SubAgentRole; title: string; subtitle: string }> = [
  { role: 'planner', title: '01. Planner Agent', subtitle: 'Breaks goal into structured execution phases' },
  { role: 'researcher', title: '02. Web Researcher', subtitle: 'Verifies live facts via Google Search grounding' },
  { role: 'coder', title: '03. Coder Agent', subtitle: 'Generates architecture, scripts, or automation payloads' },
  { role: 'executor', title: '04. Device Executor', subtitle: 'Produces actionable runbook & bridge commands' },
];

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const AgentSwarm: React.FC = () => {
  const {
    routines,
    addRoutine,
    toggleRoutine,
    deleteRoutine,
    macros,
    addMacro,
    deleteMacro,
    markMacroTriggered,
    addLog,
    setSubAgent,
    createAbortController,
    recordUsage,
    setActiveTab,
    addMessage,
  } = useOSStore();

  const [subTab, setSubTab] = useState<SwarmSubTab>('swarm');

  // Swarm state
  const [swarmGoal, setSwarmGoal] = useState(
    'Design an automated morning workflow that checks Bengaluru weather & AI tech news, summarizes it into a brief, and sends a WhatsApp digest.'
  );
  const [swarmRunning, setSwarmRunning] = useState(false);
  const [swarmSteps, setSwarmSteps] = useState<SwarmStepOutput[]>([]);

  // Live Web Researcher state
  const [researchQuery, setResearchQuery] = useState('');
  const [extractTable, setExtractTable] = useState(true);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchResult, setResearchResult] = useState<{ summary: string; sources: ChatSource[]; latencyMs: number } | null>(null);

  // Routine & Macro builder forms
  const [newRoutineName, setNewRoutineName] = useState('');
  const [newRoutineSchedule, setNewRoutineSchedule] = useState('Daily · 08:30');
  const [newRoutineCommand, setNewRoutineCommand] = useState('');

  const [newMacroName, setNewMacroName] = useState('');
  const [newMacroDesc, setNewMacroDesc] = useState('');
  const [newMacroSteps, setNewMacroSteps] = useState('Mute Notifications, Open Focus App, Set Volume 40%');

  const runSwarmMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swarmGoal.trim() || swarmRunning) return;

    setSwarmRunning(true);
    const initial: SwarmStepOutput[] = AGENT_PIPELINE.map((p) => ({
      role: p.role,
      title: p.title,
      status: 'pending',
      output: '',
    }));
    setSwarmSteps(initial);
    addLog('agent', 'SWARM', `Launching 4-agent swarm mission: "${swarmGoal.slice(0, 72)}"`);

    const ctrl = createAbortController();
    let accumulatedContext = '';

    for (let i = 0; i < AGENT_PIPELINE.length; i++) {
      const stage = AGENT_PIPELINE[i];
      setSwarmSteps((prev) =>
        prev.map((s) => (s.role === stage.role ? { ...s, status: 'running' } : s))
      );
      setSubAgent(stage.role, 'working', `Swarm: ${swarmGoal.slice(0, 42)}`);
      addLog('agent', stage.role.toUpperCase(), `Running ${stage.title}...`);

      try {
        const res = await apiClient.runSwarmStep(
          {
            agentRole: stage.role,
            goal: swarmGoal,
            priorOutputs: accumulatedContext,
          },
          ctrl.signal
        );

        accumulatedContext += `\n\n--- ${stage.title} ---\n${res.output}`;
        setSwarmSteps((prev) =>
          prev.map((s) =>
            s.role === stage.role
              ? {
                  ...s,
                  status: 'done',
                  output: res.output,
                  sources: res.sources,
                  latencyMs: res.latencyMs,
                }
              : s
          )
        );
        setSubAgent(stage.role, 'done', `Completed in ${res.latencyMs}ms`);
        addLog('success', stage.role.toUpperCase(), `Completed (${res.latencyMs}ms, ${res.usage.totalTokens} tokens).`);

        await recordUsage({
          provider: 'Google Gemini (Built-in)',
          model: res.modelUsed,
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          totalTokens: res.usage.totalTokens,
          estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
          feature: `Swarm · ${stage.role}`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Swarm halted';
        setSwarmSteps((prev) =>
          prev.map((s) => (s.role === stage.role ? { ...s, status: 'error', output: msg } : s))
        );
        setSubAgent(stage.role, 'halted', msg);
        addLog('error', 'SWARM', `Mission halted at ${stage.title}: ${msg}`);
        break;
      }
    }

    setSwarmRunning(false);
  };

  const handleRunResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchQuery.trim() || researchLoading) return;
    setResearchLoading(true);
    setSubAgent('researcher', 'working', `Researching: ${researchQuery.slice(0, 42)}`);
    addLog('agent', 'RESEARCH', `Querying live Google Search grounding: "${researchQuery}"`);

    try {
      const ctrl = createAbortController();
      const res = await apiClient.runResearch(
        { query: researchQuery.trim(), extractTable },
        ctrl.signal
      );
      setResearchResult({
        summary: res.summary,
        sources: res.sources,
        latencyMs: res.latencyMs,
      });
      setSubAgent('researcher', 'done', `${res.sources.length} sources verified`);
      addLog('success', 'RESEARCH', `Synthesized briefing with ${res.sources.length} verified sources.`);
      await recordUsage({
        provider: 'Google Gemini (Built-in)',
        model: res.modelUsed,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
        feature: 'Web Researcher',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Research failed';
      setResearchResult({ summary: `Error: ${msg}`, sources: [], latencyMs: 0 });
      addLog('error', 'RESEARCH', msg);
    } finally {
      setResearchLoading(false);
    }
  };

  const handleCreateRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoutineName.trim() || !newRoutineCommand.trim()) return;
    await addRoutine({
      name: newRoutineName.trim(),
      schedule: newRoutineSchedule.trim() || 'Daily · 09:00',
      command: newRoutineCommand.trim(),
      enabled: true,
    });
    setNewRoutineName('');
    setNewRoutineCommand('');
  };

  const handleCreateMacro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMacroName.trim()) return;
    await addMacro({
      name: newMacroName.trim(),
      description: newMacroDesc.trim() || 'Custom automated sequence',
      steps: newMacroSteps
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setNewMacroName('');
    setNewMacroDesc('');
  };

  return (
    <div className="h-full flex flex-col min-h-0 overflow-hidden">
      <div className="px-5 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-[#F8FAFC]">Agent Swarm &amp; Automation</h1>
          <p className="text-xs text-[#94A3B8]">
            Orchestrate 4 specialized agents, run Google-grounded web research, and manage scheduled routines &amp; macros.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#05050A] border border-white/[0.08]">
          {(
            [
              { id: 'swarm', label: 'Multi-Agent Swarm' },
              { id: 'research', label: 'Web Researcher' },
              { id: 'automation', label: 'Routines & Macros' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-[#7B2CBF]/25 text-[#E2D4F8]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 pb-20 md:pb-6">
        {subTab === 'swarm' && (
          <div className="space-y-5 max-w-5xl">
            <form onSubmit={runSwarmMission} className="cyber-panel rounded-2xl p-4 space-y-3">
              <label className="block text-xs font-semibold text-[#F8FAFC]">
                Swarm Mission Objective
              </label>
              <textarea
                rows={2}
                value={swarmGoal}
                onChange={(e) => setSwarmGoal(e.target.value)}
                placeholder="Describe a multi-step goal to split across Planner, Web Researcher, Coder, and Device Executor..."
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#94A3B8]">
                  Pipeline: Planner → Web Researcher (Live Search) → Coder → Device Executor
                </span>
                <button
                  type="submit"
                  disabled={swarmRunning || !swarmGoal.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#7B2CBF] hover:bg-[#9333EA] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Bot className={`w-4 h-4 ${swarmRunning ? 'animate-spin' : ''}`} />
                  <span>{swarmRunning ? 'Running Swarm...' : 'Launch Swarm'}</span>
                </button>
              </div>
            </form>

            {/* 4-Stage Output Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {AGENT_PIPELINE.map((stage) => {
                const state = swarmSteps.find((s) => s.role === stage.role);
                const status = state?.status ?? 'pending';
                return (
                  <section
                    key={stage.role}
                    className={`cyber-panel rounded-2xl p-4 flex flex-col min-h-[200px] border ${
                      status === 'running'
                        ? 'border-[#00F0FF]/55'
                        : status === 'done'
                          ? 'border-[#00FF88]/35'
                          : status === 'error'
                            ? 'border-[#FF2A5F]/45'
                            : 'border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                      <div>
                        <h2 className="text-xs font-semibold text-[#F8FAFC]">{stage.title}</h2>
                        <p className="text-[11px] text-[#94A3B8]">{stage.subtitle}</p>
                      </div>
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          status === 'running'
                            ? 'text-[#00F0FF]'
                            : status === 'done'
                              ? 'text-[#00FF88]'
                              : status === 'error'
                                ? 'text-[#FF2A5F]'
                                : 'text-[#64748B]'
                        }`}
                      >
                        {status === 'done' && state?.latencyMs ? `${state.latencyMs}ms` : status}
                      </span>
                    </div>

                    <div className="flex-1 pt-3 text-xs text-[#CBD5E1] whitespace-pre-wrap overflow-y-auto max-h-64 leading-relaxed">
                      {state?.output ? (
                        state.output
                      ) : status === 'running' ? (
                        <span className="text-[#00F0FF] font-mono">Synthesizing step output...</span>
                      ) : (
                        <span className="text-[#64748B]">Awaiting mission launch.</span>
                      )}
                    </div>

                    {state?.sources && state.sources.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-white/[0.06] flex flex-wrap gap-2">
                        {state.sources
                          .filter((s) => isSafeHttpUrl(s.uri))
                          .slice(0, 3)
                          .map((src, idx) => (
                            <a
                              key={idx}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[#00F0FF] hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span className="max-w-[160px] truncate">{src.title}</span>
                            </a>
                          ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {subTab === 'research' && (
          <div className="space-y-5 max-w-4xl">
            <form onSubmit={handleRunResearch} className="cyber-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#00F0FF]" />
                  <span>Live Web Researcher &amp; Structured Extractor</span>
                </h2>
                <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={extractTable}
                    onChange={(e) => setExtractTable(e.target.checked)}
                    className="accent-[#00F0FF]"
                  />
                  <span>Extract Data Table</span>
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={researchQuery}
                  onChange={(e) => setResearchQuery(e.target.value)}
                  placeholder="Compare top 5 open-weights local LLMs in 2026 by speed, context window, and VRAM..."
                  className="flex-1 bg-[#05050A] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
                />
                <button
                  type="submit"
                  disabled={researchLoading || !researchQuery.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#00F0FF] disabled:opacity-40 text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${researchLoading ? 'animate-spin' : ''}`} />
                  <span>{researchLoading ? 'Searching...' : 'Search Web'}</span>
                </button>
              </div>
            </form>

            {researchResult && (
              <section className="cyber-panel rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between text-xs text-[#94A3B8] font-mono tabular-nums border-b border-white/[0.06] pb-2.5">
                  <span>Google Search Grounded Briefing</span>
                  <span>{researchResult.sources.length} citations · {researchResult.latencyMs}ms</span>
                </div>

                <div className="text-xs text-[#E2E8F0] whitespace-pre-wrap leading-relaxed">
                  {researchResult.summary}
                </div>

                {researchResult.sources.length > 0 && (
                  <div className="pt-3 border-t border-white/[0.08] space-y-1.5">
                    <div className="text-xs font-semibold text-[#F8FAFC]">Verified Citations</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {researchResult.sources
                        .filter((s) => isSafeHttpUrl(s.uri))
                        .map((src, i) => (
                          <a
                            key={i}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-2 p-2.5 rounded-xl bg-[#05050A] border border-white/[0.08] hover:border-[#00F0FF]/45 text-xs text-[#00F0FF] truncate"
                          >
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {subTab === 'automation' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Scheduled Routines */}
            <section className="cyber-panel rounded-2xl p-4 space-y-4">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#00F0FF]" />
                <span>Scheduled Routines &amp; Cron Jobs</span>
              </h2>

              <form onSubmit={(e) => void handleCreateRoutine(e)} className="space-y-2 p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07]">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newRoutineName}
                    onChange={(e) => setNewRoutineName(e.target.value)}
                    placeholder="Routine name"
                    className="bg-[#0D1117] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                  <input
                    type="text"
                    value={newRoutineSchedule}
                    onChange={(e) => setNewRoutineSchedule(e.target.value)}
                    placeholder="Daily · 07:00"
                    className="bg-[#0D1117] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs font-mono text-[#F8FAFC]"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newRoutineCommand}
                    onChange={(e) => setNewRoutineCommand(e.target.value)}
                    placeholder="Autonomous action prompt..."
                    className="flex-1 bg-[#0D1117] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00F0FF] text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2.5">
                {routines.map((rt) => (
                  <div
                    key={rt.id}
                    className="p-3 rounded-xl bg-[#05050A]/75 border border-white/[0.07] flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F8FAFC]">
                        {rt.name}{' '}
                        <span className="font-mono font-normal text-[#00F0FF]">· {rt.schedule}</span>
                      </div>
                      <p className="text-xs text-[#94A3B8] mt-0.5">{rt.command}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          addMessage({
                            id: `rt_run_${Date.now()}`,
                            role: 'assistant',
                            text: `Triggered scheduled routine **${rt.name}**: "${rt.command}"`,
                            timestamp: Date.now(),
                            routeReason: `Cron · ${rt.schedule}`,
                          });
                          addLog('success', 'CRON', `Executed routine "${rt.name}".`);
                          setActiveTab('command');
                        }}
                        title="Run routine now"
                        className="p-1.5 rounded-lg bg-[#00FF88]/12 text-[#00FF88] hover:bg-[#00FF88]/25 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleRoutine(rt.id)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono border cursor-pointer ${
                          rt.enabled
                            ? 'bg-[#00F0FF]/12 border-[#00F0FF]/35 text-[#00F0FF]'
                            : 'bg-white/[0.03] border-white/[0.08] text-[#64748B]'
                        }`}
                      >
                        {rt.enabled ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteRoutine(rt.id)}
                        className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Custom Macro Builder */}
            <section className="cyber-panel rounded-2xl p-4 space-y-4">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#C084FC]" />
                <span>Custom Macro Builder (1-Tap Sequences)</span>
              </h2>

              <form onSubmit={(e) => void handleCreateMacro(e)} className="space-y-2 p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07]">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newMacroName}
                    onChange={(e) => setNewMacroName(e.target.value)}
                    placeholder="Macro name (e.g. Cinema Mode)"
                    className="bg-[#0D1117] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                  <input
                    type="text"
                    value={newMacroDesc}
                    onChange={(e) => setNewMacroDesc(e.target.value)}
                    placeholder="Short description"
                    className="bg-[#0D1117] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newMacroSteps}
                    onChange={(e) => setNewMacroSteps(e.target.value)}
                    placeholder="Comma-separated steps..."
                    className="flex-1 bg-[#0D1117] border border-white/[0.08] rounded-lg px-3 py-1.5 text-xs text-[#F8FAFC]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#7B2CBF] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2.5">
                {macros.map((mac) => (
                  <div
                    key={mac.id}
                    className="p-3 rounded-xl bg-[#05050A]/75 border border-white/[0.07] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#F8FAFC]">{mac.name}</div>
                        <div className="text-[11px] text-[#94A3B8]">{mac.description}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            void markMacroTriggered(mac.id);
                            addLog('success', 'MACRO', `Triggered "${mac.name}": ${mac.steps.join(' → ')}`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00FF88]/12 border border-[#00FF88]/35 text-[#00FF88] text-xs font-medium cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Run</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteMacro(mac.id)}
                          className="p-1.5 text-[#94A3B8] hover:text-[#FF2A5F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-[#CBD5E1]">
                      {mac.steps.join('  →  ')}
                      {mac.lastTriggered && (
                        <span className="text-[#64748B]"> · Last run {mac.lastTriggered}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
