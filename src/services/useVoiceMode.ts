import { useCallback, useEffect, useRef, useState } from 'react';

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
 * Progressive-enhancement browser Web Speech API microphone dictation hook
 * (input-only, zero backend, zero extra CSP domains).
 * Automatically aborts active recognition on tab hide (`visibilitychange`) or unmount.
 */
export function useVoiceMode() {
  const isSttSupported = getSpeechRecognitionConstructor() !== null;

  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognitionInstance | null>(null);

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
    [stopListening],
  );

  const clearVoiceError = useCallback(() => {
    setVoiceError(null);
  }, []);

  // Security & battery hygiene: immediately stop mic if tab goes to background or component unmounts
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        stopListening();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      stopListening();
    };
  }, [stopListening]);

  return {
    isSttSupported,
    isListening,
    interimTranscript,
    voiceError,
    startListening,
    stopListening,
    clearVoiceError,
  };
}
