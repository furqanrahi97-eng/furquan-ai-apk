import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileUp,
  Globe,
  History,
  ListChecks,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useOSStore } from '../../store/useOSStore';
import { apiClient } from '../../services/apiClient';
import { SafeMarkdown } from '../command/SafeMarkdown';
import type { ChatSource, SubAgentRole, SwarmExecutionRecord, SwarmStepOutput } from '../../types/os';

type SwarmSubTab = 'swarm' | 'research' | 'automation';

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
      isFinal: boolean;
    };
    length: number;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface EditablePlanStep {
  role: SubAgentRole;
  title: string;
  customInstruction: string;
  included: boolean;
}

const ALL_AGENTS: Array<{ role: SubAgentRole; title: string; subtitle: string }> = [
  { role: 'orchestrator', title: '01. Main Orchestrator', subtitle: 'Clarifies goals & coordinates downstream agents' },
  { role: 'task_planner', title: '02. Task Planning Agent', subtitle: 'Dependency-ordered execution checklist & milestones' },
  { role: 'research', title: '03. Research Agent', subtitle: 'Live Google Search grounding & fact verification' },
  { role: 'browser_research', title: '04. Browser Research Assistant', subtitle: 'Official docs, comparisons & structured tables' },
  { role: 'coding', title: '05. Coding Agent', subtitle: 'Production TypeScript, Node.js & Python modules' },
  { role: 'web_builder', title: '06. Website Builder Agent', subtitle: 'Responsive frontend layout & UI architecture' },
  { role: 'android_dev', title: '07. Android Developer Agent', subtitle: 'Kotlin, Compose & Android 16 permission specs' },
  { role: 'file_assistant', title: '08. File Assistant', subtitle: 'Path-safe file structure & backup workflows' },
  { role: 'content_creator', title: '09. Content Creation Agent', subtitle: 'Shorts/Reels hooks, scripts & social captions' },
  { role: 'qa_agent', title: '10. Quality Assurance Agent', subtitle: 'Security review & final user approval report' },
];

const WORKFLOW_TEMPLATES: Array<{
  id: string;
  label: string;
  goal: string;
  roles: SubAgentRole[];
}> = [
  {
    id: 'research_web',
    label: '1. Research Websites',
    goal: 'Research official documentation and recent benchmarks on the requested topic, cite verified sources, and produce a structured comparison.',
    roles: ['orchestrator', 'research', 'browser_research', 'qa_agent'],
  },
  {
    id: 'summarize_info',
    label: '2. Summarize Info',
    goal: 'Distill complex source material into an executive summary, key bullet points, risks, and actionable next steps.',
    roles: ['orchestrator', 'research', 'task_planner', 'qa_agent'],
  },
  {
    id: 'gen_docs',
    label: '3. Generate Documents',
    goal: 'Write a complete, well-structured technical specification or SOP document with clear sections, tables, and review checklist.',
    roles: ['orchestrator', 'task_planner', 'file_assistant', 'qa_agent'],
  },
  {
    id: 'create_web',
    label: '4. Create Websites',
    goal: 'Architect and implement a responsive, accessible website frontend with clean typography, mobile layout, and production components.',
    roles: ['orchestrator', 'task_planner', 'web_builder', 'coding', 'qa_agent'],
  },
  {
    id: 'gen_code',
    label: '5. Generate Code',
    goal: 'Design and write modular, strongly-typed production code with input validation, error handling, and unit test cases.',
    roles: ['orchestrator', 'task_planner', 'coding', 'qa_agent'],
  },
  {
    id: 'app_files',
    label: '6. Create App Project Files',
    goal: 'Produce a complete Android 16 Kotlin + Jetpack Compose / React Capacitor file manifest, manifests, and build instructions.',
    roles: ['orchestrator', 'task_planner', 'android_dev', 'file_assistant', 'qa_agent'],
  },
  {
    id: 'analyze_files',
    label: '7. Analyze Uploaded Files',
    goal: 'Inspect the uploaded file contents thoroughly, identify bugs, security risks, missing edge cases, and recommend concrete improvements.',
    roles: ['orchestrator', 'file_assistant', 'coding', 'qa_agent'],
  },
  {
    id: 'summarize_youtube',
    label: '8. Summarize YouTube / Media',
    goal: 'Break down the attached video link, transcript, or topic into chapters, core takeaways, quotes, and follow-up action items.',
    roles: ['orchestrator', 'browser_research', 'content_creator', 'qa_agent'],
  },
  {
    id: 'organize_tasks',
    label: '9. Organize Tasks & Plans',
    goal: 'Convert an ambiguous goal into a dependency-ordered milestone roadmap with priority levels, time estimates, and risks.',
    roles: ['orchestrator', 'task_planner', 'qa_agent'],
  },
  {
    id: 'gen_reports',
    label: '10. Generate Reports',
    goal: 'Compile an executive multi-section report with comparison tables, cited evidence, security audit summary, and final sign-off.',
    roles: ['orchestrator', 'research', 'browser_research', 'content_creator', 'qa_agent'],
  },
];

const PRESETS: Array<{ id: string; label: string; roles: SubAgentRole[] }> = [
  {
    id: 'core',
    label: 'Core Research & Build (5)',
    roles: ['orchestrator', 'task_planner', 'research', 'coding', 'qa_agent'],
  },
  {
    id: 'android',
    label: 'Android 16 Engineering (5)',
    roles: ['orchestrator', 'task_planner', 'android_dev', 'file_assistant', 'qa_agent'],
  },
  {
    id: 'creator',
    label: 'Creator Launch (5)',
    roles: ['orchestrator', 'browser_research', 'web_builder', 'content_creator', 'qa_agent'],
  },
  {
    id: 'all10',
    label: 'Full 10-Agent Swarm (10)',
    roles: ALL_AGENTS.map((a) => a.role),
  },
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
    swarmHistory,
    addSwarmHistory,
    updateSwarmHistoryApproval,
    recordAuditLog,
    addLog,
    setSubAgent,
    createAbortController,
    recordUsage,
    setActiveTab,
    addMessage,
    voiceLanguage,
    workspaceFiles,
  } = useOSStore();

  const [subTab, setSubTab] = useState<SwarmSubTab>('swarm');

  // Autonomous Agent Workspace & 10-Agent Swarm state
  const [swarmGoal, setSwarmGoal] = useState(
    'Design an Android 16 productivity companion workflow with offline sync, clean UI specs, and a Shorts launch script.'
  );
  const [selectedTemplate, setSelectedTemplate] = useState<string>('');
  const [selectedPreset, setSelectedPreset] = useState('core');
  const [selectedRoles, setSelectedRoles] = useState<SubAgentRole[]>(PRESETS[0].roles);
  const [swarmRunning, setSwarmRunning] = useState(false);
  const [swarmPaused, setSwarmPaused] = useState(false);
  const [swarmSteps, setSwarmSteps] = useState<SwarmStepOutput[]>([]);
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [uploadedFileNote, setUploadedFileNote] = useState<{ name: string; content: string } | null>(null);
  const [planReviewOpen, setPlanReviewOpen] = useState(false);
  const [planDraftSteps, setPlanDraftSteps] = useState<EditablePlanStep[]>([]);
  const [voiceListening, setVoiceListening] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const fileUploadRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Live Web Researcher state
  const [researchQuery, setResearchQuery] = useState('');
  const [extractTable, setExtractTable] = useState(true);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchResult, setResearchResult] = useState<{
    summary: string;
    sources: ChatSource[];
    latencyMs: number;
  } | null>(null);

  // Routine & Macro builder forms
  const [newRoutineName, setNewRoutineName] = useState('');
  const [newRoutineSchedule, setNewRoutineSchedule] = useState('Daily · 08:30');
  const [newRoutineCommand, setNewRoutineCommand] = useState('');

  const [newMacroName, setNewMacroName] = useState('');
  const [newMacroDesc, setNewMacroDesc] = useState('');
  const [newMacroSteps, setNewMacroSteps] = useState('Mute Notifications, Open Focus App, Set Volume 40%');

  const toggleRole = (role: SubAgentRole) => {
    if (swarmRunning) return;
    setSelectedPreset('custom');
    setSelectedRoles((prev) => {
      if (prev.includes(role)) {
        return prev.length > 1 ? prev.filter((r) => r !== role) : prev;
      }
      const ordered = ALL_AGENTS.map((a) => a.role);
      return [...prev, role].sort((a, b) => ordered.indexOf(a) - ordered.indexOf(b));
    });
  };

  const applyPreset = (presetId: string) => {
    if (swarmRunning) return;
    const found = PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPreset(found.id);
    setSelectedTemplate('');
    setSelectedRoles(found.roles);
  };

  const applyTemplate = (templateId: string) => {
    if (swarmRunning) return;
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setSelectedTemplate(tpl.id);
    setSelectedPreset('template');
    setSelectedRoles(tpl.roles);
    setSwarmGoal(tpl.goal);
    addLog('info', 'WORKSPACE', `Loaded workflow template "${tpl.label}" (${tpl.roles.length} steps).`);
  };

  const openPlanReviewer = () => {
    if (swarmRunning || !swarmGoal.trim()) return;
    const draft: EditablePlanStep[] = selectedRoles.map((role) => {
      const meta = ALL_AGENTS.find((a) => a.role === role)!;
      return {
        role,
        title: meta.title,
        customInstruction: meta.subtitle,
        included: true,
      };
    });
    setPlanDraftSteps(draft);
    setPlanReviewOpen(true);
  };

  const movePlanStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= planDraftSteps.length) return;
    const next = [...planDraftSteps];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    setPlanDraftSteps(next);
  };

  const toggleVoiceGoal = () => {
    if (voiceListening) {
      recognitionRef.current?.stop();
      setVoiceListening(false);
      return;
    }
    const Ctor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;

    if (!Ctor) {
      addLog('warn', 'VOICE', 'Web Speech Recognition is unavailable in this browser.');
      return;
    }

    const rec = new Ctor();
    rec.lang = voiceLanguage;
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const spoken = e.results?.[0]?.[0]?.transcript?.trim();
      if (spoken) {
        setSwarmGoal(spoken);
        addLog('success', 'VOICE', `Captured voice task objective: "${spoken.slice(0, 70)}"`);
      }
    };
    rec.onerror = () => setVoiceListening(false);
    rec.onend = () => setVoiceListening(false);
    recognitionRef.current = rec;
    setVoiceListening(true);
    rec.start();
  };

  const handleWorkspaceFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      addLog('error', 'UPLOAD', 'Uploaded workspace file exceeds 2MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? '');
      setUploadedFileNote({
        name: file.name,
        content: raw.slice(0, 12000),
      });
      setSelectedTemplate('analyze_files');
      addLog('success', 'FILE', `Attached "${file.name}" (${Math.round(file.size / 1024)} KB) to Agent Workspace context.`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const cancelSwarm = () => {
    pausedRef.current = false;
    setSwarmPaused(false);
    abortRef.current?.abort();
    abortRef.current = null;
    setSwarmRunning(false);
    addLog('warn', 'SWARM', 'Multi-agent execution stopped by user.');
  };

  const togglePauseSwarm = () => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setSwarmPaused(next);
    addLog('warn', 'SWARM', next ? 'Agent pipeline paused after current step.' : 'Agent pipeline resumed.');
  };

  const runPipeline = async (
    pipelinePlan: Array<{ role: SubAgentRole; customInstruction?: string }>,
    existingSteps: SwarmStepOutput[],
    startFromIndex = 0,
    recordIdOverride?: string
  ) => {
    setSwarmRunning(true);
    pausedRef.current = false;
    setSwarmPaused(false);
    const ctrl = createAbortController();
    abortRef.current = ctrl;

    const recordId = recordIdOverride ?? `swm_${Date.now()}`;
    setActiveRecordId(recordId);

    const effectiveGoal = uploadedFileNote
      ? `${swarmGoal.trim()}\n\n[Attached File: ${uploadedFileNote.name}]\n${uploadedFileNote.content.slice(0, 8000)}`
      : swarmGoal.trim();

    let workingSteps = [...existingSteps];
    let accumulatedContext = workingSteps
      .slice(0, startFromIndex)
      .filter((s) => s.status === 'done')
      .map((s) => `--- ${s.title} ---\n${s.output}`)
      .join('\n\n');

    for (let i = startFromIndex; i < pipelinePlan.length; i++) {
      // Wait cleanly while paused
      while (pausedRef.current && !ctrl.signal.aborted) {
        await new Promise((r) => window.setTimeout(r, 250));
      }
      if (ctrl.signal.aborted) break;

      const { role, customInstruction } = pipelinePlan[i];
      const meta = ALL_AGENTS.find((a) => a.role === role)!;

      workingSteps = workingSteps.map((s) =>
        s.role === role ? { ...s, status: 'running', errorMessage: undefined } : s
      );
      setSwarmSteps(workingSteps);
      setSubAgent(role, 'working', `Swarm: ${swarmGoal.slice(0, 42)}`);
      addLog('agent', role.toUpperCase(), `Running ${meta.title}...`);

      const goalWithStepInstruction = customInstruction
        ? `${effectiveGoal}\n\n[Step Instruction for ${meta.title}]: ${customInstruction}`
        : effectiveGoal;

      try {
        const res = await apiClient.runSwarmStep(
          {
            agentRole: role,
            goal: goalWithStepInstruction,
            priorOutputs: accumulatedContext,
          },
          ctrl.signal
        );

        accumulatedContext += `\n\n--- ${meta.title} ---\n${res.output}`;
        workingSteps = workingSteps.map((s) =>
          s.role === role
            ? {
                ...s,
                status: 'done',
                output: res.output,
                sources: res.sources,
                latencyMs: res.latencyMs,
              }
            : s
        );
        setSwarmSteps(workingSteps);
        setSubAgent(role, 'done', `Completed in ${res.latencyMs}ms`);
        addLog('success', role.toUpperCase(), `Completed (${res.latencyMs}ms, ${res.usage.totalTokens} tokens).`);

        await recordUsage({
          provider: 'Google Gemini (Built-in)',
          model: res.modelUsed,
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          totalTokens: res.usage.totalTokens,
          estimatedCostUsd: (res.usage.totalTokens / 1_000_000) * 0.35,
          feature: `Swarm · ${meta.title}`,
        });
      } catch (err) {
        const msg =
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Stopped by user'
            : err instanceof Error
              ? err.message
              : 'Agent execution failed';
        workingSteps = workingSteps.map((s) =>
          s.role === role ? { ...s, status: 'error', errorMessage: msg } : s
        );
        setSwarmSteps(workingSteps);
        setSubAgent(role, 'error', msg);
        addLog('error', 'SWARM', `Stopped at ${meta.title}: ${msg}`);
        break;
      }
    }

    const record: SwarmExecutionRecord = {
      id: recordId,
      goal: swarmGoal,
      preset: selectedTemplate || selectedPreset,
      steps: workingSteps,
      approvalStatus: 'pending',
      createdAt: Date.now(),
      completedAt: Date.now(),
    };
    await addSwarmHistory(record);
    abortRef.current = null;
    pausedRef.current = false;
    setSwarmPaused(false);
    setSwarmRunning(false);
  };

  const handleLaunchSwarm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swarmGoal.trim() || swarmRunning || selectedRoles.length === 0) return;

    setPlanReviewOpen(false);
    const initial: SwarmStepOutput[] = selectedRoles.map((role) => {
      const meta = ALL_AGENTS.find((a) => a.role === role)!;
      return {
        role,
        title: meta.title,
        status: 'pending',
        output: '',
      };
    });
    setSwarmSteps(initial);
    addLog('agent', 'SWARM', `Launching ${selectedRoles.length}-agent mission: "${swarmGoal.slice(0, 70)}"`);
    await runPipeline(
      selectedRoles.map((role) => ({ role })),
      initial,
      0
    );
  };

  const handleConfirmPlanAndRun = async () => {
    const activeSteps = planDraftSteps.filter((s) => s.included);
    if (!swarmGoal.trim() || swarmRunning || activeSteps.length === 0) return;

    setSelectedRoles(activeSteps.map((s) => s.role));
    setPlanReviewOpen(false);

    const initial: SwarmStepOutput[] = activeSteps.map((s) => ({
      role: s.role,
      title: s.title,
      status: 'pending',
      output: '',
    }));
    setSwarmSteps(initial);
    addLog('agent', 'SWARM', `Executing user-reviewed ${activeSteps.length}-step mission plan.`);
    await runPipeline(
      activeSteps.map((s) => ({ role: s.role, customInstruction: s.customInstruction })),
      initial,
      0
    );
  };

  const handleRetryFromRole = async (role: SubAgentRole) => {
    if (swarmRunning) return;
    const idx = swarmSteps.findIndex((s) => s.role === role);
    if (idx < 0) return;
    const roles = swarmSteps.map((s) => ({ role: s.role }));
    const resetSteps: SwarmStepOutput[] = swarmSteps.map((s, i) =>
      i >= idx ? { ...s, status: 'pending', output: '', errorMessage: undefined } : s
    );
    setSwarmSteps(resetSteps);
    await runPipeline(roles, resetSteps, idx, activeRecordId ?? undefined);
  };

  const exportSwarmReportMarkdown = () => {
    const md = [
      `# FURQUAN AI Autonomous Agent Report`,
      `Goal: ${swarmGoal}`,
      `Date: ${new Date().toLocaleString()}`,
      '',
      ...swarmSteps.map((s) => `## ${s.title} (${s.status})\n\n${s.output || s.errorMessage || 'No output'}\n`),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `furquan-swarm-report-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
    addLog('success', 'SWARM', 'Exported multi-agent execution report (.md).');
  };

  const completedCount = swarmSteps.filter((s) => s.status === 'done').length;
  const progressPct = swarmSteps.length > 0 ? Math.round((completedCount / swarmSteps.length) * 100) : 0;
  const activeHistoryRecord = swarmHistory.find((r) => r.id === activeRecordId);
  const allStepsDone = swarmSteps.length > 0 && completedCount === swarmSteps.length && !swarmRunning;

  const handleApprovalDecision = async (decision: 'approved' | 'rejected') => {
    if (!activeRecordId) return;
    await updateSwarmHistoryApproval(activeRecordId, decision);
    await recordAuditLog({
      actionType: 'swarm_completion',
      target: swarmGoal.slice(0, 60),
      decision,
      detail: `User ${decision} ${swarmSteps.length}-agent swarm completion report.`,
    });
    addLog(
      decision === 'approved' ? 'success' : 'warn',
      'SWARM',
      `Completion report ${decision} by user.`
    );
  };

  const handleRunResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchQuery.trim() || researchLoading) return;
    setResearchLoading(true);
    setSubAgent('research', 'working', `Researching: ${researchQuery.slice(0, 42)}`);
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
      setSubAgent('research', 'done', `${res.sources.length} sources verified`);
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
          <h1 className="text-base font-semibold text-[#F8FAFC]">Autonomous Agent Workspace &amp; Swarm</h1>
          <p className="text-xs text-[#94A3B8]">
            10 workflow templates, voice &amp; file input, editable step plans, pause/resume execution, and explicit QA approval.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#05050A] border border-white/[0.08]">
          {(
            [
              { id: 'swarm', label: 'Agent Workspace' },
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
                  ? 'bg-[#00F0FF]/15 text-[#00F0FF]'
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
          <div className="space-y-5 max-w-6xl">
            <form onSubmit={handleLaunchSwarm} className="cyber-panel rounded-2xl p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#F8FAFC]">
                  Task Objective / Mission Prompt
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={swarmRunning}
                    onClick={toggleVoiceGoal}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                      voiceListening
                        ? 'bg-[#00F0FF] border-[#00F0FF] text-[#05050A] font-semibold'
                        : 'bg-[#05050A] border-white/[0.1] text-[#CBD5E1] hover:border-[#00F0FF]/45'
                    }`}
                  >
                    {voiceListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#00F0FF]" />}
                    <span>{voiceListening ? 'Listening...' : 'Voice Task'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={swarmRunning}
                    onClick={() => fileUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#05050A] border border-white/[0.1] text-xs text-[#CBD5E1] hover:border-[#00F0FF]/45 cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5 text-[#00FF88]" />
                    <span>Upload File</span>
                  </button>
                  {workspaceFiles.some((f) => f.textPreview) && (
                    <button
                      type="button"
                      disabled={swarmRunning}
                      onClick={() => {
                        const picked = workspaceFiles.filter((f) => f.selected && f.textPreview);
                        const docs = picked.length > 0 ? picked : workspaceFiles.filter((f) => f.textPreview).slice(0, 3);
                        if (!docs.length) return;
                        setUploadedFileNote({
                          name: docs.map((d) => d.name).join(', '),
                          content: docs
                            .map((d) => `=== ${d.name} ===\n${d.textPreview ?? ''}`)
                            .join('\n\n')
                            .slice(0, 12000),
                        });
                        setSelectedTemplate('analyze_files');
                        addLog('success', 'FILE', `Loaded ${docs.length} document(s) from File Manager into Agent context.`);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#05050A] border border-white/[0.1] text-xs text-[#CBD5E1] hover:border-[#00FF88]/45 cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5 text-[#00F0FF]" />
                      <span>Use Workspace Files</span>
                    </button>
                  )}
                  <input
                    ref={fileUploadRef}
                    type="file"
                    accept=".txt,.md,.json,.ts,.tsx,.js,.py,.kt,.xml,.csv,.log,.html,.css"
                    onChange={handleWorkspaceFileUpload}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={() => setShowHistory((h) => !h)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#05050A] border border-white/[0.1] text-xs text-[#CBD5E1] hover:border-[#00F0FF]/40 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <span>History ({swarmHistory.length})</span>
                  </button>
                </div>
              </div>

              {uploadedFileNote && (
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#00FF88]/10 border border-[#00FF88]/30 text-xs text-[#00FF88]">
                  <span className="truncate font-mono">
                    Attached file context: {uploadedFileNote.name} ({uploadedFileNote.content.length} chars)
                  </span>
                  <button
                    type="button"
                    onClick={() => setUploadedFileNote(null)}
                    className="text-[#CBD5E1] hover:text-[#FF2A5F] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <textarea
                rows={3}
                value={swarmGoal}
                onChange={(e) => setSwarmGoal(e.target.value)}
                placeholder="Describe any autonomous research, file analysis, YouTube breakdown, website/code build, or Android 16 engineering mission..."
                className="w-full bg-[#05050A] border border-white/[0.1] rounded-xl p-3 text-xs text-[#F8FAFC] focus:outline-none focus:border-[#00F0FF]"
              />

              {/* 10 Autonomous Workflow Templates */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[#94A3B8]">
                  10 Workflow Templates (Click to load goal &amp; recommended agents)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {WORKFLOW_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={swarmRunning}
                      onClick={() => applyTemplate(tpl.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                        selectedTemplate === tpl.id
                          ? 'bg-[#00FF88]/15 border-[#00FF88]/45 text-[#00FF88] font-medium'
                          : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preset Selector */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={swarmRunning}
                    onClick={() => applyPreset(p.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                      selectedPreset === p.id
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF]/50 text-[#00F0FF]'
                        : 'bg-[#05050A] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* 10 Specialized Agents Toggle Matrix */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {ALL_AGENTS.map((ag) => {
                  const active = selectedRoles.includes(ag.role);
                  return (
                    <button
                      key={ag.role}
                      type="button"
                      disabled={swarmRunning}
                      onClick={() => toggleRole(ag.role)}
                      className={`text-left px-2.5 py-2 rounded-xl border text-[11px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0088FF]/15 border-[#00F0FF]/40 text-[#F8FAFC]'
                          : 'bg-[#05050A]/60 border-white/[0.06] text-[#64748B] hover:text-[#CBD5E1]'
                      }`}
                    >
                      <div className="font-semibold truncate">{ag.title.replace(/^\d+\.\s*/, '')}</div>
                      <div className="text-[10px] text-[#94A3B8] truncate">{ag.subtitle}</div>
                    </button>
                  );
                })}
              </div>

              {/* Launch / Plan Review / Pause / Stop + Real Progress Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex-1 min-w-[200px] space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#94A3B8] tabular-nums">
                    <span>
                      Pipeline: {selectedRoles.length} agent(s)
                      {swarmPaused && ' · PAUSED'}
                    </span>
                    {swarmSteps.length > 0 && (
                      <span className="text-[#00F0FF]">
                        {completedCount}/{swarmSteps.length} complete ({progressPct}%)
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#00F0FF] to-[#0088FF] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {swarmRunning && (
                    <>
                      <button
                        type="button"
                        onClick={togglePauseSwarm}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FFB800]/15 border border-[#FFB800]/45 text-[#FFB800] text-xs font-semibold cursor-pointer"
                      >
                        {swarmPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        <span>{swarmPaused ? 'Resume' : 'Pause'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={cancelSwarm}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FF2A5F]/15 hover:bg-[#FF2A5F]/25 border border-[#FF2A5F]/50 text-[#FDA4AF] text-xs font-semibold cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    </>
                  )}

                  {!swarmRunning && (
                    <button
                      type="button"
                      disabled={!swarmGoal.trim()}
                      onClick={openPlanReviewer}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] disabled:opacity-40 border border-white/[0.12] text-xs font-medium text-[#F8FAFC] cursor-pointer whitespace-nowrap"
                    >
                      <ListChecks className="w-4 h-4 text-[#00F0FF]" />
                      <span>Preview &amp; Edit Plan</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={swarmRunning || !swarmGoal.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00F0FF] hover:bg-[#38F5FF] disabled:opacity-45 text-[#05050A] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Bot className={`w-4 h-4 ${swarmRunning && !swarmPaused ? 'animate-spin' : ''}`} />
                    <span>{swarmRunning ? (swarmPaused ? 'Paused' : 'Executing...') : 'Launch Now'}</span>
                  </button>
                </div>
              </div>
            </form>

            {/* Pre-Execution Task Plan Preview & Edit Drawer */}
            {planReviewOpen && !swarmRunning && (
              <section className="cyber-panel rounded-2xl p-4 space-y-3 border border-[#00F0FF]/45">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                      <ListChecks className="w-4 h-4 text-[#00F0FF]" />
                      <span>Pre-Execution Task Plan — Review, Reorder &amp; Edit Steps</span>
                    </h2>
                    <p className="text-[11px] text-[#94A3B8]">
                      Customize each step&apos;s focus instruction or toggle steps before approving execution.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPlanReviewOpen(false)}
                    className="text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  {planDraftSteps.map((step, idx) => (
                    <div
                      key={`${step.role}_${idx}`}
                      className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center gap-2.5 ${
                        step.included
                          ? 'bg-[#05050A]/85 border-white/[0.1]'
                          : 'bg-[#05050A]/35 border-white/[0.04] opacity-55'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-[200px]">
                        <input
                          type="checkbox"
                          checked={step.included}
                          onChange={(e) =>
                            setPlanDraftSteps((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, included: e.target.checked } : p))
                            )
                          }
                          className="accent-[#00F0FF]"
                        />
                        <span className="text-xs font-semibold text-[#F8FAFC]">{step.title}</span>
                      </div>

                      <input
                        type="text"
                        value={step.customInstruction}
                        onChange={(e) =>
                          setPlanDraftSteps((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, customInstruction: e.target.value } : p
                            )
                          )
                        }
                        className="flex-1 bg-[#0D1117] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-[#CBD5E1] focus:outline-none focus:border-[#00F0FF]"
                      />

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => movePlanStep(idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 rounded bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 text-[#94A3B8] cursor-pointer"
                          title="Move step up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => movePlanStep(idx, 1)}
                          disabled={idx === planDraftSteps.length - 1}
                          className="p-1.5 rounded bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-30 text-[#94A3B8] cursor-pointer"
                          title="Move step down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPlanReviewOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.05] text-xs text-[#CBD5E1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmPlanAndRun()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#00FF88] text-[#05050A] text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Confirm &amp; Execute Plan</span>
                  </button>
                </div>
              </section>
            )}

            {/* Execution History Drawer */}
            {showHistory && (
              <section className="cyber-panel rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-[#F8FAFC]">Recent Swarm Runs (Saved Locally)</h2>
                  <button
                    type="button"
                    onClick={() => setShowHistory(false)}
                    className="text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {swarmHistory.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No completed swarm runs saved yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {swarmHistory.map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => {
                          setSwarmGoal(rec.goal);
                          setSwarmSteps(rec.steps);
                          setSelectedRoles(rec.steps.map((s) => s.role));
                          setActiveRecordId(rec.id);
                          setShowHistory(false);
                        }}
                        className="w-full text-left p-2.5 rounded-xl bg-[#05050A]/80 border border-white/[0.08] hover:border-[#00F0FF]/40 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#F8FAFC] truncate">{rec.goal}</div>
                          <div className="text-[11px] font-mono text-[#94A3B8]">
                            {rec.steps.filter((s) => s.status === 'done').length}/{rec.steps.length} agents ·{' '}
                            {new Date(rec.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-mono shrink-0 ${
                            rec.approvalStatus === 'approved'
                              ? 'text-[#00FF88]'
                              : rec.approvalStatus === 'rejected'
                                ? 'text-[#FF2A5F]'
                                : 'text-[#FFB800]'
                          }`}
                        >
                          {rec.approvalStatus}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* User Approval Gate once all steps finish */}
            {allStepsDone && (
              <section className="rounded-2xl p-4 bg-[#00F0FF]/[0.07] border border-[#00F0FF]/40 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-[#00F0FF] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-xs font-semibold text-[#F8FAFC]">
                      Completion Report Ready — User Approval Gate
                    </h2>
                    <p className="text-xs text-[#94A3B8]">
                      Review the QA Agent&apos;s findings below before approving or exporting this multi-agent plan.
                      {activeHistoryRecord && activeHistoryRecord.approvalStatus !== 'pending' && (
                        <span className="ml-2 font-mono text-[#00FF88]">
                          Status: {activeHistoryRecord.approvalStatus.toUpperCase()}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={exportSwarmReportMarkdown}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.12] text-[#F8FAFC] text-xs font-medium cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
                    <span>Export .md</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApprovalDecision('approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#00FF88]/15 hover:bg-[#00FF88]/25 border border-[#00FF88]/45 text-[#00FF88] text-xs font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve Report</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApprovalDecision('rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FF2A5F]/15 hover:bg-[#FF2A5F]/25 border border-[#FF2A5F]/45 text-[#FDA4AF] text-xs font-medium cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              </section>
            )}

            {/* Live Stage Outputs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(swarmSteps.length > 0
                ? swarmSteps
                : selectedRoles.map((role) => {
                    const meta = ALL_AGENTS.find((a) => a.role === role)!;
                    return { role, title: meta.title, status: 'pending' as const, output: '' };
                  })
              ).map((step) => {
                const meta = ALL_AGENTS.find((a) => a.role === step.role);
                return (
                  <section
                    key={step.role}
                    className={`cyber-panel rounded-2xl p-4 flex flex-col min-h-[210px] border ${
                      step.status === 'running'
                        ? 'border-[#00F0FF]/60'
                        : step.status === 'done'
                          ? 'border-[#00FF88]/35'
                          : step.status === 'error'
                            ? 'border-[#FF2A5F]/50'
                            : 'border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                      <div>
                        <h2 className="text-xs font-semibold text-[#F8FAFC]">{step.title}</h2>
                        <p className="text-[11px] text-[#94A3B8]">{meta?.subtitle}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {step.status === 'error' && !swarmRunning && (
                          <button
                            type="button"
                            onClick={() => void handleRetryFromRole(step.role)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#FFB800]/15 border border-[#FFB800]/45 text-[#FFB800] text-[11px] font-medium cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        )}
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            step.status === 'running'
                              ? 'text-[#00F0FF]'
                              : step.status === 'done'
                                ? 'text-[#00FF88]'
                                : step.status === 'error'
                                  ? 'text-[#FF2A5F]'
                                  : 'text-[#64748B]'
                          }`}
                        >
                          {step.status === 'done' && step.latencyMs ? `${step.latencyMs}ms` : step.status}
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 pt-3 text-xs text-[#CBD5E1] overflow-y-auto max-h-72 leading-relaxed">
                      {step.output ? (
                        <SafeMarkdown text={step.output} />
                      ) : step.status === 'error' ? (
                        <span className="text-[#FDA4AF] font-mono">{step.errorMessage || 'Step failed.'}</span>
                      ) : step.status === 'running' ? (
                        <span className="text-[#00F0FF] font-mono">Executing specialist agent via Gemini...</span>
                      ) : (
                        <span className="text-[#64748B]">Standing by for pipeline turn.</span>
                      )}
                    </div>

                    {'sources' in step && step.sources && step.sources.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-white/[0.06] flex flex-wrap gap-2">
                        {step.sources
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
                  placeholder="Compare Android 16 Jetpack Compose vs Capacitor 9 capabilities and permissions..."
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
                  <span>
                    {researchResult.sources.length} citations · {researchResult.latencyMs}ms
                  </span>
                </div>

                <div className="text-xs text-[#E2E8F0] leading-relaxed">
                  <SafeMarkdown text={researchResult.summary} />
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
            <section className="cyber-panel rounded-2xl p-4 space-y-4">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#00F0FF]" />
                <span>Scheduled Routines</span>
              </h2>

              <form
                onSubmit={(e) => void handleCreateRoutine(e)}
                className="space-y-2 p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07]"
              >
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
                    placeholder="Action prompt..."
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
                            routeReason: `Routine · ${rt.schedule}`,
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

            <section className="cyber-panel rounded-2xl p-4 space-y-4">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#00F0FF]" />
                <span>Custom Macro Builder (1-Tap Sequences)</span>
              </h2>

              <form
                onSubmit={(e) => void handleCreateMacro(e)}
                className="space-y-2 p-3 rounded-xl bg-[#05050A]/80 border border-white/[0.07]"
              >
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
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0088FF] text-white text-xs font-semibold cursor-pointer"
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
