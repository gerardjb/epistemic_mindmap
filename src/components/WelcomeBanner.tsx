import { useState } from 'react';
import { BookOpen, Compass, Lock, Settings2, Sparkles, X } from 'lucide-react';

export const WELCOME_DISMISSED_STORAGE_KEY = 'epistemic-atlas:welcome-dismissed:v1';

function readDismissed(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(WELCOME_DISMISSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeDismissed(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(WELCOME_DISMISSED_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export type WelcomeBannerProps = {
  isMockMode: boolean;
  onOpenSettings: () => void;
};

export function WelcomeBanner({ isMockMode, onOpenSettings }: WelcomeBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => readDismissed());

  if (dismissed) return null;

  const handleDismiss = () => {
    writeDismissed();
    setDismissed(true);
  };

  return (
    <section
      aria-label="Welcome to Epistemic Atlas"
      className="pointer-events-auto absolute right-3 bottom-16 left-3 z-20 mx-auto max-w-sm rounded-2xl border border-indigo-200/90 bg-white/96 p-4 shadow-xl backdrop-blur-md sm:right-16 sm:bottom-4 sm:left-auto sm:mx-0 dark:border-indigo-500/30 dark:bg-slate-900/95"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white dark:bg-indigo-500">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Welcome to Epistemic Atlas
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Local-first spatial knowledge map &amp; Socratic tutor
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          aria-label="Dismiss welcome guide"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <ul className="mt-3 space-y-1.5 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
        <li className="flex items-start gap-2">
          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
          <span>
            Click any glowing node to open a <strong>Learn Primer</strong> (interactive plots,
            diagrams &amp; maps) or start a <strong>Socratic Challenge</strong>.
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span>
            {isMockMode
              ? 'You are in free offline Mock mode. Connect an OpenRouter, Gemini, OpenAI, or Claude key anytime for live AI.'
              : 'Live BYOK AI provider is active. Use the Explore bar to project any arbitrary topic onto the map.'}
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>100% in your browser:</strong> keys stay in <code className="font-mono">localStorage</code>,
            progress stays in IndexedDB, and <strong>Export</strong> saves portable{' '}
            <code className="font-mono">.json</code> backups.
          </span>
        </li>
      </ul>

      <div className="mt-3.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            handleDismiss();
            onOpenSettings();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Settings2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          AI Provider
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
        >
          Got it
        </button>
      </div>
    </section>
  );
}
