import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  useVoiceMode,
  type BrowserSpeechRecognitionErrorEvent,
  type BrowserSpeechRecognitionEvent,
  type BrowserSpeechRecognitionInstance,
} from './useVoiceMode';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

describe('useVoiceMode browser microphone dictation hook', () => {
  let container: HTMLDivElement;
  let root: Root;

  const installSpeechMock = () => {
    MockSpeechRecognition.instances = [];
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
  };

  const uninstallSpeechMock = () => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    uninstallSpeechMock();
  });

  it('degrades gracefully when browser lacks SpeechRecognition', async () => {
    uninstallSpeechMock();

    let latest!: ReturnType<typeof useVoiceMode>;
    function Harness() {
      latest = useVoiceMode();
      return null;
    }

    await act(async () => {
      root.render(<Harness />);
    });

    expect(latest.isSttSupported).toBe(false);
  });

  it('captures interim/final dictation transcripts and aborts mic cleanly on tab hide or unmount', async () => {
    installSpeechMock();

    let latest!: ReturnType<typeof useVoiceMode>;
    function Harness() {
      latest = useVoiceMode();
      return null;
    }

    await act(async () => {
      root.render(<Harness />);
    });

    expect(latest.isSttSupported).toBe(true);

    const finals: string[] = [];
    await act(async () => {
      latest.startListening({
        onFinalTranscript: (text) => finals.push(text),
      });
    });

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

    // Backgrounding the tab immediately aborts an active mic
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(rec.aborted).toBe(true);
    expect(latest.isListening).toBe(false);

    // Restore document.hidden and verify unmount cleanup
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    await act(async () => {
      latest.startListening({ onFinalTranscript: () => {} });
    });
    const rec2 = MockSpeechRecognition.instances[1]!;
    await act(async () => {
      root.unmount();
    });
    expect(rec2.aborted).toBe(true);
  });
});
