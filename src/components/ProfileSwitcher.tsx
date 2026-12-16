import { GraduationCap, Settings, Users } from 'lucide-react';
import type { AudienceLevel, ProfileMetadata } from '../schema';

const AUDIENCE_LABEL: Record<AudienceLevel, string> = {
  child_elementary: 'Elementary',
  youth_middle_high: 'Kids / Youth',
  adult_general: 'Adult',
  adult_expert: 'Adult Expert',
};

export type ProfileSwitcherProps = {
  profiles: ProfileMetadata[];
  activeProfileId: string;
  onSelectProfile: (profileId: string) => void;
  onOpenProfileManager?: () => void;
};

export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onSelectProfile,
  onOpenProfileManager,
}: ProfileSwitcherProps) {
  return (
    <div
      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900/80"
      role="tablist"
      aria-label="Local profile switcher"
    >
      {profiles.map((profile) => {
        const isActive = profile.profileId === activeProfileId;
        const isKids =
          profile.audienceLevel === 'child_elementary' ||
          profile.audienceLevel === 'youth_middle_high';
        return (
          <button
            key={profile.profileId}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectProfile(profile.profileId)}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              isActive
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {isKids ? (
              <Users className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            ) : (
              <GraduationCap className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            )}
            <span>{profile.name}</span>
            <span className="hidden rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline dark:bg-slate-700/80 dark:text-slate-300">
              {AUDIENCE_LABEL[profile.audienceLevel]}
            </span>
          </button>
        );
      })}
      {onOpenProfileManager && (
        <button
          type="button"
          onClick={onOpenProfileManager}
          className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          aria-label="Manage local profiles and atlases"
          title="Manage profiles & atlases"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
