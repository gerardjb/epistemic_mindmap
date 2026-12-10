import { useEffect, useState } from 'react';
import { applyTheme, getInitialTheme, nextTheme, type Theme } from './services/theme';

const ARCHITECTURE_MODULES = [
  { name: 'src/schema/', role: 'Zod contracts, migrations & inferred types' },
  { name: 'src/engine/', role: 'Deterministic FSRS math, topology & Web Worker embeddings' },
  { name: 'src/storage/', role: 'Dexie IndexedDB profiles, BYOK key store & JSON cartridges' },
  { name: 'src/agents/', role: 'Socratic tutors (streamText) & Cartographer evaluator' },
  { name: 'src/services/', role: 'Orchestration hooks bridging storage, engine & agents' },
  { name: 'src/components/', role: 'KnowledgeCloud canvas, ChallengeDrawer & ProfileSwitcher' },
] as const;

export function App() {
  const [theme, setTheme] = useState<Theme>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Epistemic Atlas</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Local-First Spatial Knowledge Acquisition Engine
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTheme((prev) => nextTheme(prev))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            aria-label="Toggle light and dark theme"
          >
            {theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900/60">
          <p className="text-xs font-semibold tracking-wider text-indigo-600 uppercase dark:text-indigo-400">
            Step 1 Scaffold Ready
          </p>
          <h2 className="mt-1 text-2xl font-semibold">Workspace Architecture Initialized</h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Vite, React, TypeScript, Tailwind CSS, and Vitest are configured at the repository root
            with strict module boundaries matching <code className="font-mono">AGENTS.md</code>.
          </p>

          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {ARCHITECTURE_MODULES.map((mod) => (
              <li
                key={mod.name}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="font-mono text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                  {mod.name}
                </div>
                <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">{mod.role}</div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
