import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  Compass,
  Download,
  Flame,
  Moon,
  MoreVertical,
  Orbit,
  Settings2,
  Sparkles,
  Sun,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { ChallengeDrawer } from './components/ChallengeDrawer';
import { CreateSpaceModal } from './components/CreateSpaceModal';
import { ExploreTopicBar, type DistalTopicNudge } from './components/ExploreTopicBar';
import { KnowledgeCloud } from './components/KnowledgeCloud';
import { NextQuestCard } from './components/NextQuestCard';
import { NodeInspector } from './components/NodeInspector';
import { PrimerDrawer } from './components/PrimerDrawer';
import { ProfileModal } from './components/ProfileModal';
import { ProfileSwitcher } from './components/ProfileSwitcher';
import { ProviderSettingsModal } from './components/ProviderSettingsModal';
import { RigorControlBadge, RigorShiftBanner } from './components/RigorControlBadge';
import { SpaceConstellation } from './components/SpaceConstellation';
import { SpaceSwitcher } from './components/SpaceSwitcher';
import { WelcomeBanner } from './components/WelcomeBanner';
import {
  MAX_CARTRIDGE_JSON_BYTES,
  type AudienceLevel,
  type RemediationSpaceSuggestion,
  type SpaceLinkRelation,
} from './schema';
import { buildDiagnosticSnapshot } from './services/diagnostics';
import { applyTheme, getInitialTheme, nextTheme, type Theme } from './services/theme';
import { useAtlasState } from './services/useAtlasState';
import { useProviderSettings } from './services/useProviderSettings';
import { useUsageTelemetry } from './services/useUsageTelemetry';

export function App() {
  const [theme, setTheme] = useState<Theme>(() => getInitialTheme());
  const [viewMode, setViewMode] = useState<'space' | 'constellation'>('space');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCreateSpaceOpen, setIsCreateSpaceOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const [createSpaceInitialTopic, setCreateSpaceInitialTopic] = useState('');
  const [createSpaceInitialFocus, setCreateSpaceInitialFocus] = useState('');
  const [createSpaceInitialAudience, setCreateSpaceInitialAudience] = useState<
    AudienceLevel | undefined
  >(undefined);
  const [createSpaceDefaultSyncProfile, setCreateSpaceDefaultSyncProfile] = useState(false);
  const [createSpaceParentLink, setCreateSpaceParentLink] = useState<{
    targetGraphId: string;
    targetNodeId?: string;
    targetNodeLabel?: string;
    relation: SpaceLinkRelation;
    note?: string;
  } | null>(null);
  const [distalNudge, setDistalNudge] = useState<DistalTopicNudge | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    starterCartridges,
    profiles,
    activeProfile,
    graphs,
    graphSummaries,
    spaceLinks,
    constellation,
    gamificationSummary,
    effectiveGamificationLevel,
    activeGraph,
    activeSpaceRigor,
    activeSpaceAdaptiveRigor,
    lastRigorShift,
    dismissRigorShift,
    updateActiveGraphRigor,
    nodeMetrics,
    summaryStats,
    selectedNodeId,
    selectedNode,
    selectedMetrics,
    selectedSessionContext,
    selectedNodeSessions,
    socraticStrict,
    crossSpaceAnchorsEnabled,
    isChallengeOpen,
    isPrimerOpen,
    isExploringTopic,
    isSpawningBridge,
    isGeneratingCartridge,
    embedderStatus,
    storageBackend,
    statusNotice,
    clearStatusNotice,
    setSocraticStrict,
    setCrossSpaceAnchorsEnabled,
    setGamificationLevel,
    fogOfWarEnabled,
    setFogOfWarEnabled,
    selectProfile,
    createProfile,
    deleteProfile,
    updateActiveProfileAudienceLevel,
    loadStarterCartridgeIntoProfile,
    resetActiveGraphToStarter,
    selectCartridge,
    updateCartridgeMetadata,
    deleteCartridge,
    linkSpaces,
    unlinkSpaces,
    selectNode,
    openChallengeForNode,
    closeChallenge,
    openPrimerForNode,
    closePrimer,
    applySessionEvaluation,
    addProposedCandidatesToGraph,
    addPrerequisiteChainToActiveGraph,
    removeNode,
    spawnBridgeToNode,
    exploreFreeformTopic,
    createGeneratedCartridge,
    exportActiveCartridge,
    downloadActiveProfileBackup,
    importCartridgeFromJson,
    importProfileBackupFromJson,
  } = useAtlasState();

  const {
    settings: providerSettings,
    configuredKeys,
    activeProvider,
    activeProviderMeta,
    routingMode,
    resolvedTiers,
    resolveTaskModel,
    activeModelId,
    hasActiveApiKey,
    discoveredModels,
    isLoadingModels,
    modelDiscoveryError,
    setActiveProvider,
    setRoutingMode,
    setModelForProvider,
    saveApiKey,
    removeApiKey,
    getApiKey,
    refreshAvailableModels,
  } = useProviderSettings();

  const {
    providerEvents: telemetryEvents,
    routingSummary: telemetryRoutingSummary,
    modelBreakdown: telemetryModelBreakdown,
    clearTelemetry,
  } = useUsageTelemetry(activeProvider);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    setDistalNudge(null);
  }, [activeGraph.id, activeProfile.profileId]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(event.target as Node)) {
        setIsMobileMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobileMenuOpen]);

  const tutorRoute = useMemo(() => resolveTaskModel('tutor_chat'), [resolveTaskModel]);
  const primerRoute = useMemo(() => resolveTaskModel('primer_exposition'), [resolveTaskModel]);
  const evalRoute = useMemo(() => resolveTaskModel('structured_eval'), [resolveTaskModel]);
  const practiceRoute = useMemo(() => resolveTaskModel('practice_generation'), [resolveTaskModel]);
  const curriculumRoute = useMemo(() => resolveTaskModel('curriculum_design'), [resolveTaskModel]);
  const bridgeRoute = useMemo(() => resolveTaskModel('bridge_generation'), [resolveTaskModel]);
  const fastDecisionRoute = useMemo(() => resolveTaskModel('fast_decision'), [resolveTaskModel]);

  const existingNodeIds = useMemo(
    () => activeGraph.nodes.map((node) => node.id),
    [activeGraph.nodes],
  );

  const visitedNodes = useMemo(
    () => activeGraph.nodes.filter((node) => node.status === 'VISITED'),
    [activeGraph.nodes],
  );

  // Outgoing foundations/prerequisite link for Return Breadcrumb when viewing a child space
  const activeReturnLink = useMemo(() => {
    return (
      spaceLinks.find(
        (link) =>
          link.sourceGraphId === activeGraph.id &&
          (link.relation === 'remediates' || link.relation === 'prerequisite'),
      ) ?? null
    );
  }, [activeGraph.id, spaceLinks]);

  const activeReturnParentSummary = activeReturnLink
    ? graphSummaries.get(activeReturnLink.targetGraphId) ?? null
    : null;

  const isFoundationsReadyToReturn =
    Boolean(activeReturnLink) &&
    summaryStats.totalNodes > 0 &&
    summaryStats.masteredCount > 0 &&
    summaryStats.masteredCount / summaryStats.totalNodes >= 0.6;

  // Incoming linked Foundations spaces anchored to the currently selected node
  const selectedNodeLinkedSpaces = useMemo(() => {
    if (!selectedNode) return [];
    return spaceLinks
      .filter(
        (link) =>
          link.targetGraphId === activeGraph.id && link.targetNodeId === selectedNode.id,
      )
      .map((link) => {
        const summary = graphSummaries.get(link.sourceGraphId);
        return summary ? { link, summary } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  }, [activeGraph.id, graphSummaries, selectedNode, spaceLinks]);

  const openCreateSpaceModal = (draft?: {
    topic?: string;
    focusContext?: string;
    audienceLevel?: AudienceLevel;
    syncProfile?: boolean;
    parentLink?: {
      targetGraphId: string;
      targetNodeId?: string;
      targetNodeLabel?: string;
      relation: SpaceLinkRelation;
      note?: string;
    } | null;
  }) => {
    setDistalNudge(null);
    setCreateSpaceInitialTopic(draft?.topic ?? '');
    setCreateSpaceInitialFocus(draft?.focusContext ?? '');
    setCreateSpaceInitialAudience(draft?.audienceLevel);
    setCreateSpaceDefaultSyncProfile(Boolean(draft?.syncProfile));
    setCreateSpaceParentLink(draft?.parentLink ?? null);
    setIsCreateSpaceOpen(true);
  };

  const handleLaunchFoundationsSpace = (suggestion: RemediationSpaceSuggestion) => {
    openCreateSpaceModal({
      topic: suggestion.topic,
      focusContext: suggestion.focusContext,
      audienceLevel: suggestion.suggestedAudienceLevel,
      syncProfile: suggestion.suggestedAudienceLevel !== activeProfile.audienceLevel,
      parentLink: {
        targetGraphId: activeGraph.id,
        targetNodeId: selectedNode?.id,
        targetNodeLabel: selectedNode?.label,
        relation: 'remediates',
        note: suggestion.rationale,
      },
    });
  };

  const handleJumpToPrerequisiteNode = (nodeId: string) => {
    closePrimer();
    closeChallenge();
    selectNode(nodeId);
  };

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImportError(null);
    if (file.size > MAX_CARTRIDGE_JSON_BYTES) {
      setImportError(
        `Cartridge import failed: file exceeds the ${Math.round(
          MAX_CARTRIDGE_JSON_BYTES / (1024 * 1024),
        )} MB safety limit.`,
      );
      return;
    }
    try {
      const text = await file.text();
      await importCartridgeFromJson(text);
    } catch (error) {
      setImportError(
        error instanceof Error ? `Cartridge import failed: ${error.message}` : 'Invalid cartridge JSON.',
      );
    }
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <header className="z-20 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur-md sm:flex-wrap sm:gap-3 sm:px-4 sm:py-2.5 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial sm:gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs dark:bg-indigo-500">
            <Compass className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1 sm:flex-initial">
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <h1 className="hidden text-sm font-semibold tracking-tight sm:inline">
                Epistemic Atlas
              </h1>
              <SpaceSwitcher
                graphs={graphs}
                activeGraph={activeGraph}
                graphSummaries={graphSummaries}
                spaceLinks={spaceLinks}
                onSelectGraph={async (graphId, opts) => {
                  await selectCartridge(graphId, opts);
                  setViewMode('space');
                }}
                onRenameGraph={updateCartridgeMetadata}
                onDeleteGraph={deleteCartridge}
                onLinkSpaces={linkSpaces}
                onUnlinkSpaces={unlinkSpaces}
                onOpenNewSpace={() => openCreateSpaceModal()}
              />
              {viewMode === 'space' && (
                <RigorControlBadge
                  rigorLevel={activeSpaceRigor}
                  adaptiveRigor={activeSpaceAdaptiveRigor}
                  onChangeRigor={updateActiveGraphRigor}
                />
              )}
              <button
                type="button"
                onClick={() => {
                  setViewMode((prev) => {
                    const next = prev === 'constellation' ? 'space' : 'constellation';
                    if (next === 'constellation') {
                      closePrimer();
                      closeChallenge();
                      selectNode(null);
                    }
                    return next;
                  });
                }}
                aria-pressed={viewMode === 'constellation'}
                aria-label={
                  viewMode === 'constellation'
                    ? 'Return to active knowledge space'
                    : 'All knowledge spaces constellation view'
                }
                title={
                  viewMode === 'constellation'
                    ? 'Return to the active knowledge space'
                    : 'Zoom out to see all knowledge spaces and their links'
                }
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:py-0.5 ${
                  viewMode === 'constellation'
                    ? 'border-indigo-500 bg-indigo-600 text-white shadow-xs hover:bg-indigo-700 dark:border-indigo-400 dark:bg-indigo-500'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-500/50 dark:hover:text-indigo-300'
                }`}
              >
                <Orbit className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                <span className="hidden sm:inline">
                  {viewMode === 'constellation' ? 'Back to Space' : 'All Spaces'}
                </span>
              </button>
            </div>
            <p className="hidden text-[11px] text-slate-500 sm:block dark:text-slate-400">
              {summaryStats.masteredCount} mastered · {summaryStats.reviewDueCount} review due ·{' '}
              {summaryStats.scaffoldCount} scaffold · {summaryStats.frontierCount} frontier
            </p>
          </div>
        </div>

        <div className="hidden md:block">
          <ProfileSwitcher
            profiles={profiles}
            activeProfileId={activeProfile.profileId}
            onSelectProfile={(profileId) => void selectProfile(profileId)}
            onOpenProfileManager={() => setIsProfileModalOpen(true)}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {effectiveGamificationLevel !== 'off' && (
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="hidden items-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50/90 px-2 py-1.5 text-xs font-semibold text-amber-900 shadow-xs transition hover:bg-amber-100 sm:inline-flex sm:px-2.5 dark:border-amber-500/35 dark:bg-amber-950/35 dark:text-amber-200 dark:hover:bg-amber-900/50"
              title={`Thinking Streak: ${gamificationSummary.streak.currentStreakDays}d · Epistemic Medals: ${gamificationSummary.unlockedMedalCount}/${gamificationSummary.totalMedalCount}`}
              aria-label={`Open Explorer progress: ${gamificationSummary.streak.currentStreakDays} day streak and ${gamificationSummary.unlockedMedalCount} of ${gamificationSummary.totalMedalCount} medals`}
            >
              <span className="inline-flex items-center gap-0.5">
                <Flame className="h-3.5 w-3.5 text-orange-500" />
                <span className="font-mono text-[11px]">
                  {gamificationSummary.streak.currentStreakDays}d
                </span>
              </span>
              <span className="text-amber-400 dark:text-amber-600">·</span>
              <span className="inline-flex items-center gap-0.5">
                <Trophy className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                <span className="font-mono text-[11px]">
                  {gamificationSummary.unlockedMedalCount}/{gamificationSummary.totalMedalCount}
                </span>
              </span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(event) => void handleImportFileChange(event)}
            className="hidden"
            aria-label="Import knowledge cartridge JSON"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Import a portable .json knowledge cartridge"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Import</span>
          </button>

          <button
            type="button"
            onClick={exportActiveCartridge}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Export stripped .json cartridge (no embeddings or API keys)"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden 2xl:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium shadow-xs transition sm:px-2.5 ${
              hasActiveApiKey
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                : 'border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/50 dark:bg-amber-950/40 dark:text-amber-300'
            }`}
            aria-label="Open AI provider and BYOK settings"
            title={`AI Provider: ${activeProviderMeta.shortLabel}`}
          >
            <Settings2 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span className="hidden sm:inline">{activeProviderMeta.shortLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((prev) => nextTheme(prev))}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Toggle light and dark theme"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden 2xl:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
                <span className="hidden 2xl:inline">Dark</span>
              </>
            )}
          </button>

          {/* Compact Overflow Menu for Mobile / Narrow Viewports */}
          <div ref={mobileMenuRef} className="relative md:hidden">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-expanded={isMobileMenuOpen}
              aria-haspopup="menu"
              aria-label="More atlas options"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 shadow-xs transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <MoreVertical className="h-4 w-4" />
            </button>

            {isMobileMenuOpen && (
              <div
                role="menu"
                aria-label="Atlas menu"
                className="absolute top-full right-0 z-40 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 text-xs shadow-xl dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="border-b border-slate-100 px-2.5 py-2 dark:border-slate-800">
                  <div className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                    Active Profile
                  </div>
                  <div className="mt-0.5 truncate font-semibold text-slate-800 dark:text-slate-100">
                    {activeProfile.name}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    {summaryStats.masteredCount} mastered · {summaryStats.reviewDueCount} review ·{' '}
                    {summaryStats.totalNodes} nodes
                  </div>
                </div>

                <div className="space-y-0.5 py-1">
                  {effectiveGamificationLevel !== 'off' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        setIsProfileModalOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-amber-900 hover:bg-amber-50 sm:hidden dark:text-amber-200 dark:hover:bg-amber-950/50"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Trophy className="h-3.5 w-3.5 text-amber-500" />
                        <span>Explorer Progress</span>
                      </span>
                      <span className="font-mono text-[11px] font-semibold">
                        {gamificationSummary.streak.currentStreakDays}d ·{' '}
                        {gamificationSummary.unlockedMedalCount}/
                        {gamificationSummary.totalMedalCount}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsProfileModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Users className="h-3.5 w-3.5 text-indigo-500" />
                    <span>Switch / Manage Profiles</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 sm:hidden dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5 text-slate-500" />
                    <span>Import Cartridge (.json)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      exportActiveCartridge();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 sm:hidden dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5 text-slate-500" />
                    <span>Export Cartridge (.json)</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setTheme((prev) => nextTheme(prev));
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-100 sm:hidden dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {theme === 'dark' ? (
                      <>
                        <Sun className="h-3.5 w-3.5 text-amber-400" />
                        <span>Switch to Light Theme</span>
                      </>
                    ) : (
                      <>
                        <Moon className="h-3.5 w-3.5 text-indigo-500" />
                        <span>Switch to Dark Theme</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {viewMode === 'space' && lastRigorShift && (
        <RigorShiftBanner
          shift={lastRigorShift}
          onLockCurrentRigor={() => {
            void updateActiveGraphRigor({
              rigorLevel: lastRigorShift.nextRigor,
              adaptiveRigor: false,
            });
            dismissRigorShift();
          }}
          onDismiss={dismissRigorShift}
        />
      )}

      {viewMode === 'space' && activeReturnLink && activeReturnParentSummary && (
        <div
          role="navigation"
          aria-label="Return to linked parent space"
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${
            isFoundationsReadyToReturn
              ? 'border-emerald-200 bg-emerald-50/90 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/45 dark:text-emerald-200'
              : 'border-indigo-200/80 bg-indigo-50/75 text-indigo-950 dark:border-indigo-500/30 dark:bg-indigo-950/40 dark:text-indigo-200'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              void selectCartridge(activeReturnLink.targetGraphId, {
                selectNodeId: activeReturnLink.targetNodeId ?? null,
              })
            }
            className="inline-flex items-center gap-1.5 font-semibold underline-offset-2 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>
              Return to{' '}
              {activeReturnLink.targetNodeLabel
                ? `${activeReturnLink.targetNodeLabel} (${activeReturnParentSummary.title})`
                : activeReturnParentSummary.title}
            </span>
          </button>
          {isFoundationsReadyToReturn ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
              <Sparkles className="h-3 w-3" />
              <span>
                Foundations ready ({summaryStats.masteredCount}/{summaryStats.totalNodes} mastered)
              </span>
            </span>
          ) : (
            <span className="text-[11px] opacity-80">
              Foundations space · {summaryStats.masteredCount}/{summaryStats.totalNodes} mastered
            </span>
          )}
        </div>
      )}

      {(statusNotice || importError) && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
            importError || statusNotice?.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-200'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200'
          }`}
        >
          <span>{importError ?? statusNotice?.message}</span>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              clearStatusNotice();
            }}
            className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {viewMode === 'constellation' ? (
          <div className="relative min-w-0 flex-1">
            <SpaceConstellation
              constellation={constellation}
              activeGraphId={activeGraph.id}
              theme={theme}
              onEnterSpace={(graphId, opts) => {
                void selectCartridge(graphId, opts);
                setViewMode('space');
              }}
              onRenameSpace={updateCartridgeMetadata}
              onDeleteSpace={deleteCartridge}
              onOpenNewSpace={() => openCreateSpaceModal()}
            />
          </div>
        ) : (
          <div className="relative min-w-0 flex-1">
            <ExploreTopicBar
              isExploring={isExploringTopic}
              isGeneratingSpace={isGeneratingCartridge}
              embedderStatus={embedderStatus}
              distalNudge={distalNudge}
              onExploreTopic={async (topic) => {
                const result = await exploreFreeformTopic(topic);
                if (result?.needsSpaceDecision) {
                  setDistalNudge({
                    topic: result.topic,
                    activeGraphTitle: result.activeGraphTitle,
                    closestNodeLabel: result.fit.closestNodeLabel,
                    maxSimilarity: result.fit.maxSimilarity,
                    embedding: result.embedding,
                  });
                } else {
                  setDistalNudge(null);
                }
              }}
              onOpenNewSpace={() => openCreateSpaceModal()}
              onCreateSpaceFromNudge={(topic) => openCreateSpaceModal({ topic })}
              onAddDistalHereAnyway={async (nudge) => {
                setDistalNudge(null);
                await exploreFreeformTopic(nudge.topic, {
                  forcePlace: true,
                  precomputedEmbedding: nudge.embedding,
                });
              }}
              onDismissNudge={() => setDistalNudge(null)}
            />
            <KnowledgeCloud
              graph={activeGraph}
              nodeMetrics={nodeMetrics}
              theme={theme}
              selectedNodeId={selectedNodeId}
              onSelectNode={selectNode}
              fogOfWarEnabled={fogOfWarEnabled}
              fogVisibilityByNodeId={gamificationSummary.fogVisibilityByNodeId}
              onToggleFogOfWar={(enabled) => void setFogOfWarEnabled(enabled)}
              domainMastery={gamificationSummary.domainMastery}
              gamificationLevel={effectiveGamificationLevel}
            />
            {!selectedNode && !isChallengeOpen && !isPrimerOpen && (
              <WelcomeBanner
                isMockMode={activeProvider === 'mock'}
                onOpenSettings={() => setIsSettingsOpen(true)}
              />
            )}
            {!isChallengeOpen && !isPrimerOpen && (
              <NextQuestCard
                summary={gamificationSummary}
                level={effectiveGamificationLevel}
                onStartChallenge={openChallengeForNode}
                onOpenPrimer={openPrimerForNode}
                onSelectNode={selectNode}
              />
            )}
          </div>
        )}

        {viewMode === 'space' &&
          selectedNode &&
          selectedMetrics &&
          selectedSessionContext &&
          !isChallengeOpen &&
          !isPrimerOpen && (
            <NodeInspector
              node={selectedNode}
              metrics={selectedMetrics}
              sessionContext={selectedSessionContext}
              sessionHistory={selectedNodeSessions}
              visitedNodes={visitedNodes}
              linkedSpaces={selectedNodeLinkedSpaces}
              onOpenLinkedSpace={(graphId) => void selectCartridge(graphId)}
              isSpawningBridge={isSpawningBridge}
              onSpawnBridge={async ({ anchorNodeId, stepCount }) => {
                const result = await spawnBridgeToNode({
                  targetNodeId: selectedNode.id,
                  anchorNodeId,
                  stepCount,
                  providerId: activeProvider,
                  modelId: bridgeRoute.modelId,
                  fallbackModelIds: bridgeRoute.fallbackModelIds,
                  routingMode,
                  apiKey: getApiKey(activeProvider),
                });
                return result ? result.stepNodes : null;
              }}
              onSelectNode={selectNode}
              onOpenPrimer={() => openPrimerForNode(selectedNode.id)}
              onStartSession={() => openChallengeForNode(selectedNode.id)}
              onRemoveNode={() => void removeNode(selectedNode.id)}
              onClose={() => selectNode(null)}
            />
          )}

        {selectedNode && selectedSessionContext && isPrimerOpen && (
          <PrimerDrawer
            profileId={activeProfile.profileId}
            graphId={activeGraph.id}
            sessionContext={selectedSessionContext}
            existingNodeIds={existingNodeIds}
            providerId={activeProvider}
            modelId={primerRoute.modelId}
            fallbackModelIds={primerRoute.fallbackModelIds}
            fastDecisionModelId={fastDecisionRoute.isAuto ? fastDecisionRoute.modelId : undefined}
            remediationModelId={evalRoute.modelId}
            remediationFallbackModelIds={evalRoute.fallbackModelIds}
            routingMode={routingMode}
            apiKey={getApiKey(activeProvider)}
            onAddPrerequisiteNodes={addProposedCandidatesToGraph}
            onAddPrerequisiteChain={addPrerequisiteChainToActiveGraph}
            onLaunchFoundationsSpace={handleLaunchFoundationsSpace}
            onSelectNode={handleJumpToPrerequisiteNode}
            onStartChallenge={() => openChallengeForNode(selectedNode.id)}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onClose={closePrimer}
          />
        )}

        {selectedNode && selectedSessionContext && isChallengeOpen && (
          <ChallengeDrawer
            sessionContext={selectedSessionContext}
            existingNodeIds={existingNodeIds}
            providerId={activeProvider}
            modelId={tutorRoute.modelId}
            fallbackModelIds={tutorRoute.fallbackModelIds}
            evalModelId={evalRoute.modelId}
            evalFallbackModelIds={evalRoute.fallbackModelIds}
            practiceModelId={practiceRoute.modelId}
            practiceFallbackModelIds={practiceRoute.fallbackModelIds}
            routingMode={routingMode}
            apiKey={getApiKey(activeProvider)}
            onCommitEvaluation={applySessionEvaluation}
            onAddCandidates={addProposedCandidatesToGraph}
            onAddPrerequisiteChain={addPrerequisiteChainToActiveGraph}
            onLaunchFoundationsSpace={handleLaunchFoundationsSpace}
            onSelectNode={handleJumpToPrerequisiteNode}
            gamificationLevel={effectiveGamificationLevel}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onClose={closeChallenge}
          />
        )}
      </main>

      <CreateSpaceModal
        isOpen={isCreateSpaceOpen}
        initialTopic={createSpaceInitialTopic}
        initialFocusContext={createSpaceInitialFocus}
        initialAudienceLevel={createSpaceInitialAudience}
        defaultUpdateProfileAudience={createSpaceDefaultSyncProfile}
        defaultAudienceLevel={activeProfile.audienceLevel}
        activeProvider={activeProvider}
        activeProviderLabel={activeProviderMeta.label}
        activeModelId={curriculumRoute.modelId}
        hasActiveApiKey={hasActiveApiKey}
        isGenerating={isGeneratingCartridge}
        onCreateSpace={async ({
          topic,
          focusContext,
          audienceLevel,
          rigorLevel,
          alsoUpdateProfileAudience,
          nodeCount,
          signal,
        }) => {
          const created = await createGeneratedCartridge({
            topic,
            focusContext,
            audienceLevel,
            ...(rigorLevel ? { rigorLevel } : {}),
            nodeCount,
            providerId: activeProvider,
            modelId: curriculumRoute.modelId,
            fallbackModelIds: curriculumRoute.fallbackModelIds,
            routingMode,
            apiKey: getApiKey(activeProvider),
            signal,
            ...(createSpaceParentLink ? { linkToParent: createSpaceParentLink } : {}),
          });
          if (alsoUpdateProfileAudience && audienceLevel !== activeProfile.audienceLevel) {
            await updateActiveProfileAudienceLevel(audienceLevel);
          }
          setViewMode('space');
          return created;
        }}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onClose={() => setIsCreateSpaceOpen(false)}
      />

      <ProviderSettingsModal
        isOpen={isSettingsOpen}
        settings={providerSettings}
        configuredKeys={configuredKeys}
        socraticStrict={socraticStrict}
        crossSpaceAnchorsEnabled={crossSpaceAnchorsEnabled}
        routingMode={routingMode}
        resolvedTiers={resolvedTiers}
        discoveredModels={discoveredModels}
        isLoadingModels={isLoadingModels}
        modelDiscoveryError={modelDiscoveryError}
        telemetryRoutingSummary={telemetryRoutingSummary}
        telemetryModelBreakdown={telemetryModelBreakdown}
        telemetryTotalCalls={telemetryEvents.length}
        onClearTelemetry={clearTelemetry}
        getApiKey={getApiKey}
        onSelectProvider={setActiveProvider}
        onChangeRoutingMode={setRoutingMode}
        onChangeModel={setModelForProvider}
        onSaveApiKey={saveApiKey}
        onRemoveApiKey={removeApiKey}
        onRefreshModels={refreshAvailableModels}
        onToggleSocraticStrict={(strict) => void setSocraticStrict(strict)}
        onToggleCrossSpaceAnchors={(enabled) => void setCrossSpaceAnchorsEnabled(enabled)}
        onGetDiagnosticInfo={() =>
          buildDiagnosticSnapshot({
            activeProvider,
            activeModelId,
            storageBackend,
            embedderState: embedderStatus.state,
            nodeCount: activeGraph.nodes.length,
            edgeCount: activeGraph.edges.length,
          })
        }
        onClose={() => setIsSettingsOpen(false)}
      />

      <ProfileModal
        isOpen={isProfileModalOpen}
        profiles={profiles}
        activeProfile={activeProfile}
        profileGraphs={graphs}
        activeGraph={activeGraph}
        starterCartridges={starterCartridges}
        gamificationSummary={gamificationSummary}
        effectiveGamificationLevel={effectiveGamificationLevel}
        onUpdateGamificationLevel={setGamificationLevel}
        onSelectProfile={(profileId) => void selectProfile(profileId)}
        onCreateProfile={createProfile}
        onDeleteProfile={deleteProfile}
        onUpdateAudienceLevel={updateActiveProfileAudienceLevel}
        onSelectGraph={selectCartridge}
        onDeleteGraph={deleteCartridge}
        onLoadStarterCartridge={loadStarterCartridgeIntoProfile}
        onResetActiveGraph={resetActiveGraphToStarter}
        onDownloadProfileBackup={downloadActiveProfileBackup}
        onRestoreProfileBackup={importProfileBackupFromJson}
        onClose={() => setIsProfileModalOpen(false)}
      />
    </div>
  );
}
