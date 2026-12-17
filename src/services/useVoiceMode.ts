import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTextForSpeech, splitSpeechIntoChunks } from '../engine';

export const VOICE_AUTO_READ_STORAGE_KEY = 'epistemic-atlas:voice-auto-read:v1';

// Minimal structural types for standard + prefixed Web Speech Recognition
export type BrowserSpeechRecognitionAlternative = {
  transcript: string;
  confidence: number;
};

export type BrowserSpeechRecognitionResult = {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternative | undefined;
};

export type BrowserSpeechRecognitionEvent = {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: BrowserSpeechRecognitionResult | undefined;
  };
};

export type BrowserSpeechRecognitionErrorEvent = {
  readonly error: string;
  readonly message?: string;
};

export type BrowserSpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

export type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognitionInstance;

type SpeechWindow = Window & {
  SpeechRecognition?: BrowserSpeechRecognitionConstructor;
  webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
};

function getSpeechRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as SpeechWindow;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function getSpeechSynthesis(): SpeechSynthesis | null {
  if (typeof window === 'undefined') return null;
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    return null;
  }
  return window.speechSynthesis;
}

function readAutoReadPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(VOICE_AUTO_READ_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeAutoReadPreference(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(VOICE_AUTO_READ_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

function describeRecognitionError(code: string): string | null {
  switch (code) {
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow mic access in browser settings to use voice input.';
    case 'no-speech':
      return 'No speech detected. Tap the microphone and try speaking again.';
    case 'audio-capture':
      return 'No microphone was detected on this device.';
    case 'network':
      return 'Browser speech recognition service is unavailable right now.';
    default:
      return `Voice input paused (${code}).`;
  }
}

export type StartListeningOptions = {
  onFinalTranscript: (transcript: string) => void;
};

/**
 * Progressive-enhancement browser Web Speech API hook (zero backend, zero extra CSP domains).
 * Provides push-to-talk / toggle STT dictation and sentence-chunked TTS read-aloud with
 * automatic echo suppression, visibility-change teardown, and unmount cleanup.
 */
export function useVoiceMode() {
  const isSttSupported = getSpeechRecognitionConstructor() !== null;
  const isTtsSupported = getSpeechSynthesis() !== null;

  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [autoReadReplies, setAutoReadRepliesState] = useState<boolean>(() =>
    readAutoReadPreference(),
  );

  const recognitionRef = useRef<BrowserSpeechRecognitionInstance | null>(null);
  const speechGenRef = useRef<number>(0);

  const setAutoReadReplies = useCallback((enabled: boolean) => {
    setAutoReadRepliesState(enabled);
    writeAutoReadPreference(enabled);
  }, []);

  const stopSpeaking = useCallback(() => {
    speechGenRef.current += 1;
    const synth = getSpeechSynthesis();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignore browser synthesis cancel errors
      }
    }
    setIsSpeaking(false);
    setSpeakingKey(null);
  }, []);

  const stopListening = useCallback(() => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    if (active) {
      active.onresult = null;
      active.onerror = null;
      active.onend = null;
      try {
        active.abort();
      } catch {
        try {
          active.stop();
        } catch {
          // Ignore teardown errors
        }
      }
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const startListening = useCallback(
    ({ onFinalTranscript }: StartListeningOptions) => {
      const Ctor = getSpeechRecognitionConstructor();
      if (!Ctor) {
        setVoiceError('Speech recognition is not supported in this browser.');
        return;
      }

      // Echo suppression: stop any active tutor TTS before opening the mic
      stopSpeaking();
      stopListening();
      setVoiceError(null);

      try {
        const recognition = new Ctor();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang =
          (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

        recognition.onresult = (event) => {
          let interim = '';
          let finalChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            const transcript = result?.[0]?.transcript ?? '';
            if (!transcript) continue;
            if (result?.isFinal) {
              finalChunk += transcript;
            } else {
              interim += transcript;
            }
          }

          setInterimTranscript(interim.trim());
          const cleanedFinal = finalChunk.trim();
          if (cleanedFinal.length > 0) {
            onFinalTranscript(cleanedFinal);
          }
        };

        recognition.onerror = (event) => {
          const message = describeRecognitionError(event.error);
          if (message) {
            setVoiceError(message);
          }
        };

        recognition.onend = () => {
          if (recognitionRef.current === recognition) {
            recognitionRef.current = null;
          }
          setIsListening(false);
          setInterimTranscript('');
        };

        recognitionRef.current = recognition;
        setIsListening(true);
        recognition.start();
      } catch (err) {
        recognitionRef.current = null;
        setIsListening(false);
        setInterimTranscript('');
        setVoiceError(
          err instanceof Error ? err.message : 'Unable to start browser voice recognition.',
        );
      }
    },
    [stopListening, stopSpeaking],
  );

  const speakText = useCallback(
    (rawMarkdown: string, key = 'default') => {
      const synth = getSpeechSynthesis();
      if (!synth) return;

      // Echo suppression: close mic before speaking aloud
      stopListening();
      stopSpeaking();
      setVoiceError(null);

      const spoken = formatTextForSpeech(rawMarkdown);
      const chunks = splitSpeechIntoChunks(spoken, 180);
      if (chunks.length === 0) return;

      const gen = speechGenRef.current;
      setIsSpeaking(true);
      setSpeakingKey(key);

      const lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

      const speakChunkAt = (index: number) => {
        if (speechGenRef.current !== gen) return;
        const chunk = chunks[index];
        if (!chunk) {
          setIsSpeaking(false);
          setSpeakingKey(null);
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunk);
        utterance.lang = lang;
        utterance.rate = 1.02;

        utterance.onend = () => {
          if (speechGenRef.current !== gen) return;
          if (index + 1 < chunks.length) {
            speakChunkAt(index + 1);
          } else {
            setIsSpeaking(false);
            setSpeakingKey(null);
          }
        };

        utterance.onerror = () => {
          if (speechGenRef.current !== gen) return;
          setIsSpeaking(false);
          setSpeakingKey(null);
        };

        try {
          synth.speak(utterance);
        } catch {
          if (speechGenRef.current === gen) {
            setIsSpeaking(false);
            setSpeakingKey(null);
          }
        }
      };

      speakChunkAt(0);
    },
    [stopListening, stopSpeaking],
  );

  const stopAllVoice = useCallback(() => {
    stopListening();
    stopSpeaking();
  }, [stopListening, stopSpeaking]);

  const clearVoiceError = useCallback(() => {
    setVoiceError(null);
  }, []);

  // Security & battery hygiene: immediately stop mic/TTS if tab goes to background or component unmounts
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        stopAllVoice();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      stopAllVoice();
    };
  }, [stopAllVoice]);

  return {
    isSttSupported,
    isTtsSupported,
    isListening,
    interimTranscript,
    voiceError,
    isSpeaking,
    speakingKey,
    autoReadReplies,
    setAutoReadReplies,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
    stopAllVoice,
    clearVoiceError,
  };
}
