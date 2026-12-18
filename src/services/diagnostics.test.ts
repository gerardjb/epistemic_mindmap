import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { setByokApiKey } from '../storage';
import { APP_VERSION, buildDiagnosticSnapshot } from './diagnostics';

describe('Web diagnostics snapshot', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('keeps APP_VERSION synced with package.json', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'),
    ) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });

  it('includes version and runtime metadata while never leaking BYOK API keys', () => {
    setByokApiKey('openrouter', 'sk-or-v1-secret-must-never-appear');
    setByokApiKey('google', 'AIza-secret-must-never-appear');

    const raw = buildDiagnosticSnapshot({
      activeProvider: 'openrouter',
      activeModelId: 'google/gemini-2.5-flash',
      storageBackend: 'indexeddb',
      embedderState: 'ready',
      nodeCount: 14,
      edgeCount: 18,
    });

    expect(raw).not.toContain('sk-or-v1-secret-must-never-appear');
    expect(raw).not.toContain('AIza-secret-must-never-appear');

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(parsed.version).toBe(APP_VERSION);
    expect(parsed.activeProvider).toBe('openrouter');
    expect(parsed.nodeCount).toBe(14);
    expect(parsed.edgeCount).toBe(18);
  });
});
