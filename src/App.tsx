import { useEffect, useState } from 'react';
import { Compass, Moon, Sun } from 'lucide-react';
import { KnowledgeCloud } from './components/KnowledgeCloud';
import { NodeInspector } from './components/NodeInspector';
import { ProfileSwitcher } from './components/ProfileSwitcher';
import { applyTheme, getInitialTheme, nextTheme, type Theme } from './services/theme';
import { useAtlasState } from './services/useAtlasState';

export function App() {
  const [theme, setTheme] = useState<Theme>(() => getInitialTheme());
  const {
    cartridges,
    activeGraph,
    nodeMetrics,
    summaryStats,
    selectedNodeId,
    selectedNode,
    selectedMetrics,
    selectedSessionContext,
    selectCartridge,
    selectNode,
  } = useAtlasState();

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <header className="z-10 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs dark:bg-indigo-500">
            <Compass className="h-4.5 w-4.5" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight">Epistemic Atlas</h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {summaryStats.masteredCount} mastered · {summaryStats.reviewDueCount} review due ·{' '}
              {summaryStats.scaffoldCount} scaffold · {summaryStats.frontierCount} frontier
            </p>
          </div>
        </div>

        <ProfileSwitcher
          cartridges={cartridges}
          activeGraphId={activeGraph.id}
          onSelectCartridge={selectCartridge}
        />

        <button
          type="button"
          onClick={() => setTheme((prev) => nextTheme(prev))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          aria-label="Toggle light and dark theme"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span>Light</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-indigo-600" />
              <span>Dark</span>
            </>
          )}
        </button>
      </header>

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-w-0 flex-1">
          <KnowledgeCloud
            graph={activeGraph}
            nodeMetrics={nodeMetrics}
            theme={theme}
            selectedNodeId={selectedNodeId}
            onSelectNode={selectNode}
          />
        </div>

        {selectedNode && selectedMetrics && selectedSessionContext && (
          <NodeInspector
            node={selectedNode}
            metrics={selectedMetrics}
            sessionContext={selectedSessionContext}
            onClose={() => selectNode(null)}
          />
        )}
      </main>
    </div>
  );
}
