export type VoiceGenderPref = 'auto' | 'female' | 'male';

const FEMALE_HINTS = [
  'female', 'aria', 'zira', 'heera', 'swara', 'neerja', 'kalpana', 'lekha',
  'aditi', 'raveena', 'veena', 'samantha', 'victoria', 'karen', 'moira',
  'tessa', 'fiona', 'siri', 'google हिन्दी', 'hindi', 'natural', 'aria',
];

const MALE_HINTS = [
  'male', 'ravi', 'hemant', 'prabhat', 'madhur', 'david', 'mark', 'daniel',
  'alex', 'fred', 'george', 'arthur', 'ryan', 'guy', 'christopher',
];

export function selectBestSpeechVoice(
  voices: SpeechSynthesisVoice[],
  lang: 'en-IN' | 'hi-IN' | 'en-US',
  preferredName: string,
  genderPref: VoiceGenderPref = 'female'
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  const langPrefix = lang.split('-')[0].toLowerCase();
  const sameLocale = voices.filter((v) => v.lang.toLowerCase() === lang.toLowerCase());
  const sameLang = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
  const pool = sameLocale.length > 0 ? sameLocale : sameLang.length > 0 ? sameLang : voices;

  if (genderPref === 'female') {
    const female = pool.find((v) => FEMALE_HINTS.some((h) => v.name.toLowerCase().includes(h)));
    if (female) return female;
  } else if (genderPref === 'male') {
    const male = pool.find((v) => MALE_HINTS.some((h) => v.name.toLowerCase().includes(h)));
    if (male) return male;
  }

  return pool[0] ?? voices[0];
}

export function speakWithLipSync(
  text: string,
  options: {
    lang: 'en-IN' | 'hi-IN' | 'en-US';
    voiceName?: string;
    genderPref?: VoiceGenderPref;
    onStart?: () => void;
    onSyllable?: (energy: number) => void;
    onEnd?: () => void;
  }
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    options.onEnd?.();
    return () => {};
  }

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = options.lang;
  utter.rate = 1.0;
  utter.pitch = options.genderPref === 'male' ? 0.92 : 1.06;

  const voices = window.speechSynthesis.getVoices();
  const chosen = selectBestSpeechVoice(
    voices,
    options.lang,
    options.voiceName ?? '',
    options.genderPref ?? 'female'
  );
  if (chosen) utter.voice = chosen;

  let pulseTimer: number | null = null;
  let speaking = true;

  utter.onstart = () => {
    options.onStart?.();
    pulseTimer = window.setInterval(() => {
      if (!speaking) return;
      const energy = 0.35 + Math.random() * 0.65;
      options.onSyllable?.(energy);
    }, 95);
  };

  utter.onboundary = () => {
    options.onSyllable?.(0.9);
  };

  const cleanup = () => {
    speaking = false;
    if (pulseTimer !== null) {
      window.clearInterval(pulseTimer);
      pulseTimer = null;
    }
    options.onSyllable?.(0);
    options.onEnd?.();
  };

  utter.onend = cleanup;
  utter.onerror = cleanup;

  window.speechSynthesis.speak(utter);

  return () => {
    speaking = false;
    if (pulseTimer !== null) {
      window.clearInterval(pulseTimer);
      pulseTimer = null;
    }
    window.speechSynthesis.cancel();
    options.onSyllable?.(0);
    options.onEnd?.();
  };
}
