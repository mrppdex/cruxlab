import { Bot, Dumbbell, Footprints } from 'lucide-react';
import type { CrossLabSettings } from '../types/climbing';

export interface CrossLabSettingsControlsProps {
  settings: CrossLabSettings;
  onChange: (patch: Partial<CrossLabSettings>) => void;
  compact?: boolean;
}

interface ToggleRowProps {
  id: string;
  checked: boolean;
  onToggle: () => void;
  icon: typeof Bot;
  iconColorClass: string;
  title: string;
  description: string;
}

function ToggleRow({
  id,
  checked,
  onToggle,
  icon: Icon,
  iconColorClass,
  title,
  description,
}: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconColorClass}`} aria-hidden="true" />
        <div className="space-y-0.5 min-w-0">
          <label
            htmlFor={id}
            className="block text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            {title}
          </label>
          <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
            {description}
          </p>
        </div>
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-lead)] ${
          checked
            ? 'border-[var(--accent-optimal)] bg-[var(--accent-optimal)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-surface-muted)]'
        }`}
      >
        <span className="sr-only">
          {title}: {checked ? 'Enabled' : 'Disabled'}
        </span>
        <span
          aria-hidden="true"
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

export function CrossLabSettingsControls({
  settings,
  onChange,
  compact = false,
}: CrossLabSettingsControlsProps) {
  return (
    <div className={compact ? 'space-y-2' : 'grid grid-cols-1 md:grid-cols-3 gap-3'}>
      <ToggleRow
        id={`toggle-cross-agent-${compact ? 'c' : 'f'}`}
        checked={settings.crossAppAgentEnabled}
        onToggle={() => onChange({ crossAppAgentEnabled: !settings.crossAppAgentEnabled })}
        icon={Bot}
        iconColorClass="text-[var(--accent-lead)]"
        title="Cross-Lab AI Agent"
        description="Enable AI Coach cross-app coordination, incoming peer notes, and automatic handoffs to Fieldwork & BiegaTak."
      />

      <ToggleRow
        id={`toggle-fieldwork-load-${compact ? 'c' : 'f'}`}
        checked={settings.includeFieldworkLoad}
        onToggle={() => onChange({ includeFieldworkLoad: !settings.includeFieldworkLoad })}
        icon={Dumbbell}
        iconColorClass="text-[var(--accent-boulder)]"
        title="Fieldwork Cross-Lab Load"
        description="Include 48h/7d Fieldwork (strength & Beastmaker) finger and upper-body load in safety guardrails and readiness."
      />

      <ToggleRow
        id={`toggle-biegatak-load-${compact ? 'c' : 'f'}`}
        checked={settings.includeBiegatakLoad}
        onToggle={() => onChange({ includeBiegatakLoad: !settings.includeBiegatakLoad })}
        icon={Footprints}
        iconColorClass="text-[var(--accent-optimal)]"
        title="BiegaTak Cross-Lab Load"
        description="Include 48h/7d BiegaTak (running) systemic and lower-body load in safety guardrails and readiness."
      />
    </div>
  );
}

export default CrossLabSettingsControls;
