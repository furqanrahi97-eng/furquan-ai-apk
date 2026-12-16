import { useEffect, useRef } from 'react';
import { useOSStore } from '../store/useOSStore';
import { playWakeChime } from '../services/soundFx';
import { routeAssistantIntent } from '../services/intentRouter';

interface RecognitionResultEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [alt: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const WAKE_PHRASES = [
  'hey furquan',
  'furquan ai',
  'ok furquan',
  'furquan',
  'hey aether',
  'hey jarvis',
  'jarvis',
];

export function useWakeWordListener() {
  const wakeWordEnabled = useOSStore((s) => s.wakeWordEnabled);
  const voiceLanguage = useOSStore((s) => s.voiceLanguage);
  const setActiveTab = useOSStore((s) => s.setActiveTab);
  const setOrbState = useOSStore((s) => s.setOrbState);
  const setAssistantMood = useOSStore((s) => s.setAssistantMood);
  const queueCommand = useOSStore((s) => s.queueCommand);
  const startNewMission = useOSStore((s) => s.startNewMission);
  const sendFilesToVideoStudio = useOSStore((s) => s.sendFilesToVideoStudio);
  const setDevPromptDraft = useOSStore((s) => s.setDevPromptDraft);
  const addLog = useOSStore((s) => s.addLog);
  const toggleWakeWord = useOSStore((s) => s.toggleWakeWord);

  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const activeRef = useRef(false);

  useEffect(() => {
    activeRef.current = wakeWordEnabled;

    if (!wakeWordEnabled) {
      recRef.current?.stop();
      recRef.current = null;
      return;
    }

    const Ctor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionInstance;
          webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
        }
      ).webkitSpeechRecognition;

    if (!Ctor) {
      addLog('warn', 'WAKE', 'Browser does not support continuous Web Speech Wake-Word detection.');
      toggleWakeWord();
      return;
    }

    const recognition = new Ctor();
    recognition.lang = voiceLanguage;
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (!res.isFinal) continue;
        const transcript = (res[0]?.transcript ?? '').trim();
        const lower = transcript.toLowerCase();

        const matched = WAKE_PHRASES.find((phrase) => lower.includes(phrase));
        if (matched) {
          playWakeChime();
          const idx = lower.indexOf(matched) + matched.length;
          const afterWake = transcript.slice(idx).replace(/^[,:\s]+/, '').trim();
          setOrbState('listening');
          setAssistantMood('listening');
          addLog('success', 'WAKE', `Wake-word "${matched}" detected.`);

          if (afterWake.length >= 2) {
            void routeAssistantIntent(afterWake, {
              workspaceFiles: useOSStore.getState().workspaceFiles,
              setActiveTab,
              startNewMission,
              sendFilesToVideoStudio,
              setDevPromptDraft,
              queueCommand,
              addLog,
            }).then((intent) => {
              if (intent.handled) {
                setAssistantMood('completed');
                window.setTimeout(() => {
                  setOrbState('idle');
                  setAssistantMood('idle');
                }, 1600);
              } else {
                setActiveTab('command');
                queueCommand(afterWake);
              }
            });
          } else {
            window.setTimeout(() => {
              setOrbState('idle');
              setAssistantMood('idle');
            }, 1800);
          }
        }
      }
    };

    recognition.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        addLog('error', 'WAKE', 'Microphone permission denied for Wake-Word listener.');
        toggleWakeWord();
      }
    };

    recognition.onend = () => {
      if (activeRef.current) {
        window.setTimeout(() => {
          if (activeRef.current) {
            try {
              recognition.start();
            } catch {
              // Ignore rapid restart race
            }
          }
        }, 450);
      }
    };

    recRef.current = recognition;
    try {
      recognition.start();
      addLog('info', 'WAKE', 'Foreground Wake-Word active — say "Hey Furquan" followed by a command.');
    } catch {
      // Ignore if already started
    }

    return () => {
      activeRef.current = false;
      recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        // Ignore stop race
      }
      recRef.current = null;
    };
  }, [
    wakeWordEnabled,
    voiceLanguage,
    setActiveTab,
    setOrbState,
    setAssistantMood,
    queueCommand,
    startNewMission,
    sendFilesToVideoStudio,
    setDevPromptDraft,
    addLog,
    toggleWakeWord,
  ]);
}
