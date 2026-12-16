import { nativeAndroid } from './nativeAndroidPlugin';
import type { NavTab, WorkspaceFileItem } from '../types/os';

export interface VoiceIntentResult {
  handled: boolean;
  spokenResponse: string;
  navigateTo?: NavTab;
  actionSummary?: string;
}

/**
 * Resolves explicit user voice & text intents across Phone Control, Files,
 * Video Studio, App Builder, Research, and Chat without pretending to run unsupported actions.
 */
export async function routeAssistantIntent(
  rawText: string,
  ctx: {
    workspaceFiles: WorkspaceFileItem[];
    setActiveTab: (tab: NavTab) => void;
    startNewMission: () => Promise<void>;
    sendFilesToVideoStudio: (files: WorkspaceFileItem[]) => void;
    setDevPromptDraft: (prompt: string) => void;
    queueCommand: (cmd: string) => void;
    addLog: (level: 'info' | 'success' | 'warn' | 'error' | 'agent', source: string, message: string) => void;
  }
): Promise<VoiceIntentResult> {
  const lower = rawText.trim().toLowerCase();

  // 1. Open installed apps ("Open YouTube", "Open Gallery", "Open WhatsApp", "Open Settings")
  const openAppMatch = lower.match(
    /^(?:please\s+)?(?:open|launch)\s+(youtube|gallery|photos|whatsapp|chrome|browser|gmail|maps|camera|settings)\b/
  );
  if (openAppMatch) {
    const app = openAppMatch[1];
    const res = await nativeAndroid.launchApp(app === 'photos' ? 'gallery' : app);
    ctx.addLog(res.ok ? 'success' : 'info', 'VOICE-ACTION', res.message);
    return {
      handled: true,
      spokenResponse: res.ok
        ? `Opening ${app} now.`
        : `${app} launcher note: ${res.message}`,
      actionSummary: res.message,
    };
  }

  // 2. Start a new chat
  if (/\b(start a new chat|new chat|new mission|naya chat)\b/i.test(lower)) {
    await ctx.startNewMission();
    ctx.setActiveTab('command');
    return {
      handled: true,
      spokenResponse: 'Started a fresh chat session for you.',
      navigateTo: 'command',
      actionSummary: 'Created new conversation thread',
    };
  }

  // 3. Find my video / show my files
  if (/\b(find my video|find my file|open files|open file manager|my videos|show my files)\b/i.test(lower)) {
    ctx.setActiveTab('files');
    const videoCount = ctx.workspaceFiles.filter((f) => f.kind === 'video').length;
    return {
      handled: true,
      spokenResponse:
        videoCount > 0
          ? `Found ${videoCount} video file${videoCount === 1 ? '' : 's'} in your Secure File Manager.`
          : 'Opened Secure File Manager. Select your device folder or pick videos to browse them.',
      navigateTo: 'files',
      actionSummary: 'Opened Secure File Manager',
    };
  }

  // 4. Create a video from selected files
  if (/\b(create a video from selected|make video from selected|open video studio|edit video)\b/i.test(lower)) {
    const selected = ctx.workspaceFiles.filter((f) => f.selected && (f.kind === 'video' || f.kind === 'image' || f.kind === 'audio'));
    if (selected.length > 0) {
      ctx.sendFilesToVideoStudio(selected);
      return {
        handled: true,
        spokenResponse: `Loaded ${selected.length} selected media file${selected.length === 1 ? '' : 's'} into AI Video Studio.`,
        navigateTo: 'content',
        actionSummary: `Queued ${selected.length} selected clip(s) into Video Studio`,
      };
    }
    ctx.setActiveTab('content');
    return {
      handled: true,
      spokenResponse: 'Opened AI Video Studio. Pick photos or videos from your gallery to generate an edited video.',
      navigateTo: 'content',
      actionSummary: 'Opened AI Video Studio',
    };
  }

  // 5. Read my selected document
  if (/\b(read my selected document|read selected file|summarize selected document)\b/i.test(lower)) {
    const doc = ctx.workspaceFiles.find((f) => f.selected && f.textPreview);
    if (doc) {
      ctx.setActiveTab('command');
      ctx.queueCommand(`Read and summarize this selected document "${doc.name}":\n\n${doc.textPreview?.slice(0, 6000)}`);
      return {
        handled: true,
        spokenResponse: `Reading "${doc.name}" in Chat now.`,
        navigateTo: 'command',
        actionSummary: `Sent "${doc.name}" to Chat`,
      };
    }
    ctx.setActiveTab('files');
    return {
      handled: true,
      spokenResponse: 'Please select a text or document file inside File Manager first so I can read it.',
      navigateTo: 'files',
      actionSummary: 'Opened File Manager for document selection',
    };
  }

  // 6. Create a website
  if (/\b(create a website|build a website|make a website|website banao)\b/i.test(lower)) {
    ctx.setDevPromptDraft(rawText);
    ctx.setActiveTab('studio');
    return {
      handled: true,
      spokenResponse: 'Opened App Studio with your website prompt ready to generate.',
      navigateTo: 'studio',
      actionSummary: 'Pre-filled App Studio website builder',
    };
  }

  // 7. Generate a report
  if (/\b(generate a report|create a report|write a report|report banao)\b/i.test(lower)) {
    ctx.setActiveTab('swarm');
    return {
      handled: true,
      spokenResponse: 'Opened Autonomous Agent Workspace. Choose template 10 or click Run Swarm to generate your report.',
      navigateTo: 'swarm',
      actionSummary: 'Navigated to Autonomous Agent report pipeline',
    };
  }

  // 8. Search the internet -> route to Command Hub / Agent Research
  if (/\b(search the internet|search web|google search)\b/i.test(lower)) {
    ctx.setActiveTab('command');
    ctx.queueCommand(rawText);
    return {
      handled: true,
      spokenResponse: 'Searching via FURQUAN AI Chat now.',
      navigateTo: 'command',
      actionSummary: 'Dispatched search query to AI Chat',
    };
  }

  return { handled: false, spokenResponse: '' };
}
