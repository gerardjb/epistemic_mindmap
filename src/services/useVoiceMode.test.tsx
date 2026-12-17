import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useVoiceMode,
  type BrowserSpeechRecognitionErrorEvent,
  type BrowserSpeechRecognitionEvent,
  type BrowserSpeechRecognitionInstance,
} from './useVoiceMode';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class MockUtterance {
  text: string;
  lang = '';
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

class MockSpeechRecognition implements BrowserSpeechRecognitionInstance {
  static instances: MockSpeechRecognition[] = [];

  continuous = false;
  interimResults = false;
  lang = 'en-US';
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null = null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  aborted = false;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }

  start() {
    this.started = true;
  }

  stop() {
    this.started = false;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
    this.started = false;
  }

  emitResult(transcript: string, isFinal: boolean) {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal,
          length: 1,
          0: { transcript, confidence: 0.95 },
        },
      },
    });
  }
}

describe('useVoiceMode Web Speech API hook', () => {
  let container: HTMLDivElement;
  let root: Root;
  let spokenUtterances: MockUtterance[];
  let cancelSpy: ReturnType<typeof vi.fn>;

  const installSpeechMocks = () => {
    MockSpeechRecognition.instances = [];
    spokenUtterances = [];
    cancelSpy = vi.fn();

    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      writable: true,
      value: MockSpeechRecognition,
    });
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(globalThis, 'SpeechSynthesisUtterance', {
      configurable: true,
      writable: true,
      value: MockUtterance,
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      writable: true,
      value: {
        speak: (utt: MockUtterance) => {
          spokenUtterances.push(utt);
        },
        cancel: cancelSpy,
      },
    });
  };

  const uninstallSpeechMocks = () => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    delete (window as unknown as Record<string, unknown>).speechSynthesis;
    delete (globalThis as unknown as Record<string, unknown>).SpeechSynthesisUtterance;
  };

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    uninstallSpeechMocks();
  });

  it('degrades gracefully when browser lacks SpeechRecognition and speechSynthesis', async () => {
    uninstallSpeechMocks();

    let latest!: ReturnType<typeof useVoiceMode>;
    function Harness() {
      latest = useVoiceMode();
      return null;
    }

    await act(async () => {
      root.render(<Harness />);
    });

    expect(latest.isSttSupported).toBe(false);
    expect(latest.isTtsSupported).toBe(false);
  });

  it('captures dictation transcripts, enforces echo suppression, chunks TTS, and stops on tab hide', async () => {
    installSpeechMocks();

    let latest!: ReturnType<typeof useVoiceMode>;
    function Harness() {
      latest = useVoiceMode();
      return null;
    }

    await act(async () => {
      root.render(<Harness />);
    });

    expect(latest.isSttSupported).toBe(true);
    expect(latest.isTtsSupported).toBe(true);

    // 1. Start TTS first, then start mic -> echo suppression cancels TTS
    await act(async () => {
      latest.speakText('First sentence. Second sentence.', 'msg-1');
    });
    expect(latest.isSpeaking).toBe(true);
    expect(spokenUtterances).toHaveLength(1);
    expect(spokenUtterances[0]?.text).toBe('First sentence.');

    const finals: string[] = [];
    await act(async () => {
      latest.startListening({
        onFinalTranscript: (text) => finals.push(text),
      });
    });

    expect(cancelSpy).toHaveBeenCalled();
    expect(latest.isSpeaking).toBe(false);
    expect(latest.isListening).toBe(true);
    const rec = MockSpeechRecognition.instances[0]!;

    await act(async () => {
      rec.emitResult('because variance scales', false);
    });
    expect(latest.interimTranscript).toBe('because variance scales');

    await act(async () => {
      rec.emitResult('because variance scales with dimension', true);
    });
    expect(finals).toEqual(['because variance scales with dimension']);

    // 2. Starting TTS while listening aborts active mic (reverse echo suppression)
    await act(async () => {
      latest.speakText('Part one. Part two.', 'msg-2');
    });
    expect(rec.aborted).toBe(true);
    expect(latest.isListening).toBe(false);
    expect(latest.isSpeaking).toBe(true);
    expect(latest.speakingKey).toBe('msg-2');

    // Finishing chunk 0 advances automatically to chunk 1, then clears isSpeaking
    await act(async () => {
      spokenUtterances[spokenUtterances.length - 1]?.onend?.();
    });
    expect(spokenUtterances[spokenUtterances.length - 1]?.text).toBe('Part two.');
    await act(async () => {
      spokenUtterances[spokenUtterances.length - 1]?.onend?.();
    });
    expect(latest.isSpeaking).toBe(false);

    // 3. Backgrounding the tab immediately aborts an active mic
    await act(async () => {
      latest.startListening({ onFinalTranscript: () => {} });
    });
    const rec2 = MockSpeechRecognition.instances[1]!;
    expect(latest.isListening).toBe(true);

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(rec2.aborted).toBe(true);
    expect(latest.isListening).toBe(false);

    // Restore document.hidden
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });

    // 4. Persists autoReadReplies preference
    await act(async () => {
      latest.setAutoReadReplies(true);
    });
    expect(latest.autoReadReplies).toBe(true);
  });
});
