import { GraduationCap, Users } from 'lucide-react';
import type { AudienceLevel, KnowledgeGraph } from '../schema';

const AUDIENCE_LABEL: Record<AudienceLevel, string> = {
  child_elementary: 'Elementary',
  youth_middle_high: 'Kids / Youth',
  adult_general: 'Adult',
  adult_expert: 'Adult Expert',
};

export type ProfileSwitcherProps = {
  cartridges: KnowledgeGraph[];
  activeGraphId: string;
  onSelectCartridge: (graphId: string) => void;
};

export function ProfileSwitcher({
  cartridges,
  activeGraphId,
  onSelectCartridge,
}: ProfileSwitcherProps) {
  return (
    <div
      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900/80"
      role="tablist"
      aria-label="Profile and starter cartridge switcher"
    >
      {cartridges.map((cartridge) => {
        const isActive = cartridge.id === activeGraphId;
        const isKids =
          cartridge.defaultAudienceLevel === 'child_elementary' ||
          cartridge.defaultAudienceLevel === 'youth_middle_high';
        return (
          <button
            key={cartridge.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectCartridge(cartridge.id)}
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
            <span>{cartridge.title}</span>
            <span className="hidden rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline dark:bg-slate-700/80 dark:text-slate-300">
              {AUDIENCE_LABEL[cartridge.defaultAudienceLevel]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
