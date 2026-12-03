import { Platform } from 'react-native';

let expoSpeechModule: any = null;
try {
  // Loaded lazily so web or environments without native speech never fail at startup
  expoSpeechModule = require('expo-speech');
} catch {
  expoSpeechModule = null;
}

let cachedBestLanguage: string | undefined | null = null;

async function resolveBestSpeechLanguage(): Promise<string | undefined> {
  if (cachedBestLanguage !== null) return cachedBestLanguage;
  try {
    if (expoSpeechModule?.getAvailableVoicesAsync) {
      const voices: any[] = await expoSpeechModule.getAvailableVoicesAsync();
      if (Array.isArray(voices) && voices.length > 0) {
        const langs = voices
          .map((v) => String(v?.language || '').trim())
          .filter(Boolean);
        const preferred =
          langs.find((l) => l.toLowerCase() === 'en-ng') ||
          langs.find((l) => l.toLowerCase() === 'en-gb') ||
          langs.find((l) => l.toLowerCase() === 'en-us') ||
          langs.find((l) => l.toLowerCase().startsWith('en'));
        cachedBestLanguage = preferred || undefined;
        return cachedBestLanguage;
      }
    }
  } catch {
    // Fall back to system default TTS language
  }
  cachedBestLanguage = undefined;
  return undefined;
}

export async function speakTextAloud(
  text: string,
  onDone?: () => void
): Promise<boolean> {
  const clean = (text || '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*#_`~>\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    onDone?.();
    return false;
  }

  // Android TextToSpeech max input length is ~4000 chars; cap safely at 3600 chars
  const speakable = clean.length > 3600 ? `${clean.slice(0, 3597)}...` : clean;

  try {
    if (expoSpeechModule?.speak) {
      await stopSpeakingAloud();
      const lang = await resolveBestSpeechLanguage();
      let retriedDefault = false;

      const speakWithOpts = (languageOpt?: string) => {
        const opts: any = {
          rate: 0.95,
          pitch: 1.0,
          onDone: () => onDone?.(),
          onStopped: () => onDone?.(),
          onError: () => {
            // If explicit language failed on device TTS engine, retry once with system default
            if (languageOpt && !retriedDefault) {
              retriedDefault = true;
              speakWithOpts(undefined);
              return;
            }
            onDone?.();
          },
        };
        if (languageOpt) opts.language = languageOpt;
        expoSpeechModule.speak(speakable, opts);
      };

      speakWithOpts(lang);
      return true;
    }
  } catch {
    // Fall through to Web SpeechSynthesis fallback
  }

  try {
    const synth = (globalThis as any)?.window?.speechSynthesis;
    const Utterance = (globalThis as any)?.window?.SpeechSynthesisUtterance;
    if (synth && Utterance) {
      synth.cancel();
      const u = new Utterance(speakable);
      u.lang = 'en-NG';
      u.rate = 0.95;
      u.onend = () => onDone?.();
      u.onerror = () => onDone?.();
      synth.speak(u);
      return true;
    }
  } catch {
    // Graceful silent fallback
  }

  onDone?.();
  return false;
}

export async function stopSpeakingAloud(): Promise<void> {
  try {
    if (expoSpeechModule?.stop) {
      await expoSpeechModule.stop();
    }
  } catch {}
  try {
    const synth = (globalThis as any)?.window?.speechSynthesis;
    if (synth) synth.cancel();
  } catch {}
}

export interface SpeechCaptureSession {
  stop: () => void;
}

export function isLiveSpeechRecognitionSupported(): boolean {
  if (Platform.OS === 'web') {
    const w = (globalThis as any)?.window;
    return Boolean(w?.SpeechRecognition || w?.webkitSpeechRecognition);
  }
  return false;
}

export function startSpeechRecognitionCapture(callbacks: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (friendlyMessage: string) => void;
  onEnd: () => void;
}): SpeechCaptureSession | null {
  try {
    const w = (globalThis as any)?.window;
    const SpeechRec = w?.SpeechRecognition || w?.webkitSpeechRecognition;
    if (!SpeechRec) {
      callbacks.onError(
        'Live voice dictation is not available on this device right now. Tap any spoken request below or type your question.'
      );
      return null;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-NG';
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event: any) => {
      let transcript = '';
      let isFinal = false;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
        if (event.results[i].isFinal) isFinal = true;
      }
      if (transcript.trim()) {
        callbacks.onTranscript(transcript.trim(), isFinal);
      }
    };

    rec.onerror = (ev: any) => {
      const code = String(ev?.error || '');
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        callbacks.onError(
          'Microphone permission was declined. You can enable microphone access in settings or use the visual buttons below.'
        );
      } else {
        callbacks.onError(
          'Could not hear clearly. Try again or tap one of the quick questions below.'
        );
      }
    };

    rec.onend = () => callbacks.onEnd();
    rec.start();

    return {
      stop: () => {
        try {
          rec.stop();
        } catch {}
      },
    };
  } catch {
    callbacks.onError(
      'Voice recognition is unavailable right now. Every action can still be completed by tapping buttons.'
    );
    return null;
  }
}

export type LandlordVoiceAction =
  | { kind: 'navigate'; target: 'arrears' | 'vacant' | 'maintenance' | 'tenants' | 'rent_out' | 'announcements' }
  | { kind: 'ai_query'; prompt: string };

export function parseLandlordVoiceIntent(utterance: string): LandlordVoiceAction {
  const q = utterance.toLowerCase();
  if (q.includes('not paid') || q.includes('owe') || q.includes('arrears') || q.includes('unpaid')) {
    return { kind: 'navigate', target: 'arrears' };
  }
  if (q.includes('vacant') || q.includes('empty')) {
    return { kind: 'navigate', target: 'vacant' };
  }
  if (q.includes('maintenance') || q.includes('repair') || q.includes('leak') || q.includes('fault')) {
    return { kind: 'navigate', target: 'maintenance' };
  }
  if (q.includes('rent out') || q.includes('new tenant')) {
    return { kind: 'navigate', target: 'rent_out' };
  }
  if (q.includes('announcement') || q.includes('notice')) {
    return { kind: 'navigate', target: 'announcements' };
  }
  return { kind: 'ai_query', prompt: utterance.trim() };
}

export type TenantVoiceAction =
  | { kind: 'navigate'; target: 'rent_due' | 'receipts' | 'agreement' | 'chat_landlord' }
  | { kind: 'report_defect'; category: string; description: string }
  | { kind: 'house_search'; prompt: string };

export function parseTenantVoiceIntent(utterance: string, hasActiveTenancy: boolean): TenantVoiceAction {
  const q = utterance.toLowerCase();
  if (
    hasActiveTenancy &&
    (q.includes('report') ||
      q.includes('leak') ||
      q.includes('broken') ||
      q.includes('spoil') ||
      q.includes('plumb') ||
      q.includes('roof') ||
      q.includes('spark') ||
      q.includes('fault'))
  ) {
    let category = 'General';
    if (q.includes('roof') || q.includes('ceiling')) category = 'Roofing';
    else if (q.includes('pipe') || q.includes('water') || q.includes('sink') || q.includes('toilet') || q.includes('leak')) category = 'Plumbing';
    else if (q.includes('light') || q.includes('wire') || q.includes('power') || q.includes('socket') || q.includes('spark')) category = 'Electrical';
    else if (q.includes('ac') || q.includes('air') || q.includes('fan')) category = 'HVAC';
    else if (q.includes('door') || q.includes('lock') || q.includes('gate')) category = 'Security';
    else if (q.includes('wall') || q.includes('crack')) category = 'Structural';
    return { kind: 'report_defect', category, description: utterance.trim() };
  }

  if (hasActiveTenancy && (q.includes('rent due') || q.includes('when is my rent') || q.includes('balance') || q.includes('owe'))) {
    return { kind: 'navigate', target: 'rent_due' };
  }
  if (hasActiveTenancy && q.includes('receipt')) {
    return { kind: 'navigate', target: 'receipts' };
  }
  if (hasActiveTenancy && q.includes('agreement')) {
    return { kind: 'navigate', target: 'agreement' };
  }
  if (hasActiveTenancy && (q.includes('message landlord') || q.includes('call landlord') || q.includes('chat landlord'))) {
    return { kind: 'navigate', target: 'chat_landlord' };
  }
  return { kind: 'house_search', prompt: utterance.trim() };
}
