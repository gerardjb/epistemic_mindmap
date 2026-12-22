import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookOpen,
  Download,
  GraduationCap,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  MAX_PROFILE_BACKUP_BYTES,
  type AudienceLevel,
  type GamificationLevel,
  type GamificationSummary,
  type KnowledgeGraph,
  type ProfileMetadata,
} from '../schema';
import { EpistemicMedalsShelf } from './EpistemicMedalsShelf';

const AUDIENCE_OPTIONS: Array<{ value: AudienceLevel; label: string; hint: string }> = [
  {
    value: 'child_elementary',
    label: 'Elementary',
    hint: 'Warm, concrete, everyday language with gentle steps',
  },
  {
    value: 'youth_middle_high',
    label: 'Kids / Youth',
    hint: 'Energetic, relatable school and real-world analogies',
  },
  {
    value: 'adult_general',
    label: 'Adult General',
    hint: 'Clear intuitive reasoning without heavy jargon',
  },
  {
    value: 'adult_expert',
    label: 'Adult Expert',
    hint: 'Rigorous formal mechanisms, edge cases, and transfer',
  },
];

export type ProfileModalProps = {
  isOpen: boolean;
  profiles: ProfileMetadata[];
  activeProfile: ProfileMetadata;
  profileGraphs: KnowledgeGraph[];
  activeGraph: KnowledgeGraph;
  starterCartridges: KnowledgeGraph[];
  gamificationSummary?: GamificationSummary;
  effectiveGamificationLevel?: GamificationLevel;
  onUpdateGamificationLevel?: (level: GamificationLevel) => Promise<void>;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (input: {
    name: string;
    audienceLevel: AudienceLevel;
    starterCartridgeId?: string;
  }) => Promise<unknown>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onUpdateAudienceLevel: (level: AudienceLevel) => Promise<void>;
  onSelectGraph: (graphId: string) => Promise<void>;
  onDeleteGraph?: (graphId: string) => Promise<unknown>;
  onLoadStarterCartridge: (starterId: string) => Promise<void>;
  onResetActiveGraph: () => Promise<void>;
  onDownloadProfileBackup?: () => Promise<void>;
  onRestoreProfileBackup?: (rawJson: string) => Promise<unknown>;
  onClose: () => void;
};

export function ProfileModal({
  isOpen,
  profiles,
  activeProfile,
  profileGraphs,
  activeGraph,
  starterCartridges,
  gamificationSummary,
  effectiveGamificationLevel = 'subtle',
  onUpdateGamificationLevel,
  onSelectProfile,
  onCreateProfile,
  onDeleteProfile,
  onUpdateAudienceLevel,
  onSelectGraph,
  onDeleteGraph,
  onLoadStarterCartridge,
  onResetActiveGraph,
  onDownloadProfileBackup,
  onRestoreProfileBackup,
  onClose,
}: ProfileModalProps) {
  const [nameDraft, setNameDraft] = useState('');
  const [audienceDraft, setAudienceDraft] = useState<AudienceLevel>('adult_general');
  const [starterDraft, setStarterDraft] = useState<string>(starterCartridges[0]?.id ?? '');
  const [confirmDeleteGraphId, setConfirmDeleteGraphId] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setConfirmDeleteGraphId(null);
      setBackupError(null);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isActiveGraphStarter = starterCartridges.some((c) => c.id === activeGraph.id);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!nameDraft.trim() || isCreating) return;
    setIsCreating(true);
    try {
      await onCreateProfile({
        name: nameDraft.trim(),
        audienceLevel: audienceDraft,
        starterCartridgeId: starterDraft || undefined,
      });
      setNameDraft('');
    } finally {
      setIsCreating(false);
    }
  };

  const handleRestoreFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onRestoreProfileBackup) return;

    setBackupError(null);
    if (file.size > MAX_PROFILE_BACKUP_BYTES) {
      setBackupError(
        `Profile backup exceeds the ${Math.round(
          MAX_PROFILE_BACKUP_BYTES / (1024 * 1024),
        )} MB safety limit.`,
      );
      return;
    }

    try {
      const text = await file.text();
      await onRestoreProfileBackup(text);
    } catch (error) {
      setBackupError(
        error instanceof Error ? error.message : 'Failed to restore profile backup.',
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-manager-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600/10 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="profile-manager-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Local Profiles &amp; Atlases
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Each profile stores its own isolated knowledge graphs and session history in IndexedDB.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            aria-label="Close profile manager"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Active Profile Settings & Atlases */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Active Profile: {activeProfile.name}
                </h3>
              </div>

              {isActiveGraphStarter && (
                <button
                  type="button"
                  onClick={() => void onResetActiveGraph()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                  title="Reset current starter cartridge progress back to its initial seed state"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Current Atlas
                </button>
              )}
            </div>

            <div>
              <label
                htmlFor="active-audience-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Audience Register (calibrates tutor vocabulary without changing graph topology)
              </label>
              <select
                id="active-audience-select"
                value={activeProfile.audienceLevel}
                onChange={(event) =>
                  void onUpdateAudienceLevel(event.target.value as AudienceLevel)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {AUDIENCE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.hint}
                  </option>
                ))}
              </select>
            </div>

            {onUpdateGamificationLevel && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Expedition Mode (Quests, Streaks &amp; Epistemic Medals)
                  </span>
                  <div
                    role="group"
                    aria-label="Gamification intensity"
                    className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                  >
                    {(
                      [
                        { id: 'full', label: 'Full' },
                        { id: 'subtle', label: 'Subtle' },
                        { id: 'off', label: 'Off' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void onUpdateGamificationLevel(opt.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                          effectiveGamificationLevel === opt.id
                            ? 'bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Defaults to Full for youth profiles and Subtle for adults. Rewards real causal
                  reasoning, misconception repair, and active recall—never clicks or passive reading.
                </p>
              </div>
            )}

            {/* Cartridges inside active profile */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
                <span>Atlases in &ldquo;{activeProfile.name}&rdquo;</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {profileGraphs.map((g) => {
                  const isCurrent = g.id === activeGraph.id;
                  const canDelete = Boolean(onDeleteGraph && profileGraphs.length > 1);
                  const isConfirming = confirmDeleteGraphId === g.id;
                  return (
                    <div
                      key={g.id}
                      className={`inline-flex items-center gap-1 rounded-lg border transition ${
                        isCurrent
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/20 dark:text-indigo-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void onSelectGraph(g.id)}
                        className="px-3 py-1.5 text-xs font-medium"
                      >
                        {g.title} ({g.nodes.length})
                      </button>
                      {canDelete &&
                        (isConfirming ? (
                          <div className="flex items-center gap-1 pr-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteGraphId(null);
                                void onDeleteGraph!(g.id);
                              }}
                              className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteGraphId(null)}
                              className="rounded px-1 py-0.5 text-[10px] text-slate-500 hover:text-slate-700 dark:text-slate-400"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGraphId(g.id)}
                            aria-label={`Remove atlas ${g.title}`}
                            title={`Remove "${g.title}"`}
                            className="mr-1 rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ))}
                    </div>
                  );
                })}

                {starterCartridges
                  .filter((starter) => !profileGraphs.some((g) => g.id === starter.id))
                  .map((starter) => (
                    <button
                      key={starter.id}
                      type="button"
                      onClick={() => void onLoadStarterCartridge(starter.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:border-indigo-400 dark:hover:text-indigo-300"
                    >
                      <Plus className="h-3 w-3" />
                      Add {starter.title}
                    </button>
                  ))}
              </div>
            </div>

            {/* Full Profile Backup & Restore */}
            {(onDownloadProfileBackup || onRestoreProfileBackup) && (
              <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Portable Profile Backup (Phone ↔ Laptop)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onDownloadProfileBackup && (
                      <button
                        type="button"
                        disabled={isBackingUp}
                        onClick={async () => {
                          setBackupError(null);
                          setIsBackingUp(true);
                          try {
                            await onDownloadProfileBackup();
                          } finally {
                            setIsBackingUp(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Download className="h-3 w-3 text-indigo-500" />
                        <span>Backup Profile (.json)</span>
                      </button>
                    )}
                    {onRestoreProfileBackup && (
                      <>
                        <input
                          ref={backupInputRef}
                          type="file"
                          accept="application/json,.json"
                          onChange={(event) => void handleRestoreFileChange(event)}
                          className="hidden"
                          aria-label="Restore profile backup JSON"
                        />
                        <button
                          type="button"
                          onClick={() => backupInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/40 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-900/50"
                        >
                          <Upload className="h-3 w-3" />
                          <span>Restore Backup</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Exports all spaces, cross-space links, cached primers, and session history into
                  one <code className="font-mono">.profile.json</code> file. Embeddings are stripped
                  and BYOK API keys are never included.
                </p>
                {backupError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800 dark:border-rose-500/35 dark:bg-rose-950/40 dark:text-rose-200"
                  >
                    {backupError}
                  </div>
                )}
              </div>
            )}
          </section>

          {gamificationSummary && effectiveGamificationLevel !== 'off' && (
            <EpistemicMedalsShelf
              summary={gamificationSummary}
              activeGraphTitle={activeGraph.title}
            />
          )}

          {/* Existing Profiles List */}
          <section>
            <div className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              All Local Profiles ({profiles.length})
            </div>
            <ul className="mt-2 space-y-2">
              {profiles.map((profile) => {
                const isActive = profile.profileId === activeProfile.profileId;
                return (
                  <li
                    key={profile.profileId}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                      isActive
                        ? 'border-indigo-400 bg-indigo-50/60 dark:border-indigo-500/60 dark:bg-indigo-500/15'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProfile(profile.profileId)}
                      className="flex flex-1 items-center gap-2 text-left"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {profile.name}
                      </span>
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {AUDIENCE_OPTIONS.find((o) => o.value === profile.audienceLevel)?.label ??
                          profile.audienceLevel}
                      </span>
                      {isActive && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                          Active
                        </span>
                      )}
                    </button>

                    {profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void onDeleteProfile(profile.profileId)}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        aria-label={`Delete profile ${profile.name}`}
                        title={`Delete profile ${profile.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {gamificationSummary && effectiveGamificationLevel !== 'off' && (
            <EpistemicMedalsShelf
              summary={gamificationSummary}
              activeGraphTitle={activeGraph.title}
            />
          )}

          {/* Create New Profile Form */}
          <form
            onSubmit={(event) => void handleCreate(event)}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <UserPlus className="h-4 w-4 text-indigo-500" />
              <span>Create New Local Profile</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="new-profile-name"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Profile Name
                </label>
                <input
                  id="new-profile-name"
                  type="text"
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  placeholder="e.g., Maya (Grade 5), Guest"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="new-profile-audience"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Audience Level
                </label>
                <select
                  id="new-profile-audience"
                  value={audienceDraft}
                  onChange={(event) => setAudienceDraft(event.target.value as AudienceLevel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {AUDIENCE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="new-profile-starter"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Starter Cartridge
                </label>
                <select
                  id="new-profile-starter"
                  value={starterDraft}
                  onChange={(event) => setStarterDraft(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {starterCartridges.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!nameDraft.trim() || isCreating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Profile</span>
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
