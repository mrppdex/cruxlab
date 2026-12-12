import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  CalendarDays,
  CalendarRange,
  Cloud,
  Compass,
  HelpCircle,
  Moon,
  ShieldCheck,
  Sun,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { ircraToGradeLabel } from '../engine/grades';
import type { CloudSyncStatus } from '../lib/cloudSync';
import type { AthleteProfile, GradeScale, SafetyAssessment, ThemeMode } from '../types/climbing';
import { TermTooltip } from './TermTooltip';

export type AppTabId =
  | 'dashboard'
  | 'plan'
  | 'coach'
  | 'analytics'
  | 'profile'
  | 'competition'
  | 'research'
  | 'help';

export interface LayoutProps {
  activeTab: AppTabId;
  onSelectTab: (tab: AppTabId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  gradeScale: GradeScale;
  onChangeGradeScale: (scale: GradeScale) => void;
  athlete: AthleteProfile;
  safety: SafetyAssessment;
  cloudStatus?: CloudSyncStatus;
  onOpenAuth?: () => void;
  onOpenCalendar?: () => void;
  children: ReactNode;
}

const NAV_TABS: { id: AppTabId; label: string; shortLabel: string; icon: typeof Compass }[] = [
  { id: 'dashboard', label: 'Command Center', shortLabel: 'Command', icon: Compass },
  { id: 'plan', label: 'Plan Studio', shortLabel: 'Plan', icon: CalendarRange },
  { id: 'coach', label: 'AI Coach', shortLabel: 'Coach', icon: Bot },
  { id: 'analytics', label: 'Analytics Lab', shortLabel: 'Analytics', icon: Activity },
  { id: 'profile', label: 'Profile & Safety', shortLabel: 'Safety', icon: ShieldCheck },
  { id: 'competition', label: 'Comp Prep', shortLabel: 'Comp', icon: Trophy },
  { id: 'research', label: 'Research Base', shortLabel: 'Research', icon: BookOpen },
  { id: 'help', label: 'Help & Glossary', shortLabel: 'Help', icon: HelpCircle },
];

const GRADE_SCALES: { value: GradeScale; label: string }[] = [
  { value: 'font', label: 'Font' },
  { value: 'v_scale', label: 'V-Scale' },
  { value: 'french', label: 'French' },
  { value: 'yds', label: 'YDS' },
];

const BUILD_APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0';
const BUILD_APP_GIT_DATE =
  typeof __APP_GIT_DATE__ !== 'undefined' &&
  typeof __APP_GIT_DATE__ === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(__APP_GIT_DATE__)
    ? __APP_GIT_DATE__
    : null;

export function formatAppVersionLabel(
  version: string | null | undefined,
  gitUpdatedAt: string | null | undefined,
): string {
  return `v${version || '0.0.0'} · ${gitUpdatedAt ? `updated ${gitUpdatedAt}` : 'git date unavailable'}`;
}

export function Layout({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  gradeScale,
  onChangeGradeScale,
  athlete,
  safety,
  cloudStatus,
  onOpenAuth,
  onOpenCalendar,
  children,
}: LayoutProps) {
  const [appMeta, setAppMeta] = useState<{ version: string; gitUpdatedAt: string | null }>({
    version: BUILD_APP_VERSION,
    gitUpdatedAt: BUILD_APP_GIT_DATE,
  });

  useEffect(() => {
    let cancelled = false;
    if (typeof fetch !== 'function') return;
    void fetch('/shared/app-versions.json', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (data: { apps?: { cruxlab?: { version?: unknown; gitUpdatedAt?: unknown } } } | null) => {
          if (cancelled) return;
          const entry = data?.apps?.cruxlab;
          if (!entry || typeof entry !== 'object') return;
          const nextVersion =
            typeof entry.version === 'string' && entry.version.trim()
              ? entry.version.trim()
              : BUILD_APP_VERSION;
          const candidateDate =
            typeof entry.gitUpdatedAt === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(entry.gitUpdatedAt)
              ? entry.gitUpdatedAt
              : null;
          setAppMeta((prev) => ({
            version: nextVersion,
            gitUpdatedAt: candidateDate ?? prev.gitUpdatedAt,
          }));
        },
      )
      .catch(() => {
        // Keep build-time metadata when /shared/app-versions.json is unavailable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
    }
  }, [theme]);

  const disc = athlete.primaryDiscipline ?? 'combined';
  const boulderLabel = ircraToGradeLabel(athlete.currentBoulderIrcra, gradeScale);
  const leadLabel = ircraToGradeLabel(athlete.currentLeadIrcra, gradeScale);

  const phvBadgeClass =
    safety.epiphysealRiskLevel === 'high'
      ? 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)] border-[var(--accent-risk-border)]'
      : safety.epiphysealRiskLevel === 'moderate'
        ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]'
        : 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)] border-[var(--accent-optimal-border)]';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            {/* Brand + Athlete Telemetry Pill */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--text-inverse)] font-display font-bold text-sm tracking-tight shadow-xs">
                  CL
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-bold tracking-tight">
                      CruxLab
                    </span>
                    <span className="hidden sm:inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-1.5 py-0.5 text-[10px] font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)]">
                      Telemetry v1
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] hidden md:block">
                    Evidence-Based Climbing <TermTooltip termId="periodization">Periodization</TermTooltip> &amp; Load Science
                  </p>
                </div>
              </div>

              <div className="hidden lg:block h-6 w-px bg-[var(--border-subtle)] mx-1" />

              {/* Athlete Badge + PHV Pill */}
              <div className="hidden sm:inline-flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectTab('profile')}
                  className="inline-flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-3 py-1.5 text-left transition-colors cursor-pointer"
                  title="Open Athlete Profile & Safety Guardrails"
                >
                  <UserCheck className="h-4 w-4 text-[var(--accent-lead)] shrink-0" aria-hidden="true" />
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)] truncate max-w-[140px]">
                      {athlete.name}
                    </span>
                    <span className="font-mono-telemetry text-[var(--text-muted)]">
                      {athlete.age}y · {athlete.sex === 'female' ? 'F' : 'M'}
                    </span>
                    {disc !== 'lead' && (
                      <span className="inline-flex items-center rounded bg-[var(--accent-boulder-soft)] px-1.5 py-0.5 font-mono-telemetry text-[11px] font-semibold text-[var(--accent-boulder)]">
                        B: {boulderLabel}
                      </span>
                    )}
                    {disc !== 'boulder' && (
                      <span className="inline-flex items-center rounded bg-[var(--accent-lead-soft)] px-1.5 py-0.5 font-mono-telemetry text-[11px] font-semibold text-[var(--accent-lead)]">
                        L: {leadLabel}
                      </span>
                    )}
                  </div>
                </button>
                {safety.isYouth ? (
                  <span
                    className={`hidden xl:inline-flex items-center rounded border px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold uppercase ${phvBadgeClass}`}
                  >
                    <TermTooltip termId="phv">{safety.phvStatus.replace('_', '-')}</TermTooltip>
                  </span>
                ) : safety.isMasters ? (
                  <span
                    title="Masters Tendon & Recovery Guardrails"
                    className={`hidden xl:inline-flex items-center rounded border px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold uppercase ${phvBadgeClass}`}
                  >
                    MASTERS 35+
                  </span>
                ) : (
                  <span
                    title="Adult Tendon & Load Guardrails"
                    className={`hidden xl:inline-flex items-center rounded border px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold uppercase ${phvBadgeClass}`}
                  >
                    ADULT
                  </span>
                )}
              </div>
            </div>

            {/* Controls: Grade Scale + Theme Toggle */}
            <div className="flex items-center gap-2">
              <TermTooltip
                termId="grade_scales"
                showIcon
                className="hidden md:inline-flex text-[11px] font-medium text-[var(--text-muted)]"
              >
                Grade Scale
              </TermTooltip>
              <div
                className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5"
                role="group"
                aria-label="Grade scale selector"
              >
                {GRADE_SCALES.map((scale) => {
                  const active = gradeScale === scale.value;
                  return (
                    <button
                      key={scale.value}
                      type="button"
                      onClick={() => onChangeGradeScale(scale.value)}
                      aria-pressed={active}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs font-semibold'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {scale.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={`Switch to ${theme === 'dark' ? 'Warm Chalk light' : 'Carbon Slate dark'} theme`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-[var(--accent-boulder)]" aria-hidden="true" />
                    <span className="hidden sm:inline">Warm Chalk</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-[var(--accent-lead)]" aria-hidden="true" />
                    <span className="hidden sm:inline">Carbon Slate</span>
                  </>
                )}
              </button>

              {onOpenCalendar && (
                <button
                  type="button"
                  onClick={onOpenCalendar}
                  title="Open 7-day / 14-day cross-sport PAWEL-DOS Calendar"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <CalendarDays className="h-3.5 w-3.5 text-[var(--accent-boulder)]" aria-hidden="true" />
                  <span className="hidden sm:inline">Calendar</span>
                </button>
              )}

              {onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  title={
                    cloudStatus?.user
                      ? `Signed in as ${cloudStatus.user.email} (${cloudStatus.state})`
                      : 'Sign in to sync CruxLab, Fieldwork & BiegaTak'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    cloudStatus?.user
                      ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline max-w-[130px] truncate">
                    {cloudStatus?.user
                      ? cloudStatus.state === 'syncing'
                        ? 'Syncing…'
                        : cloudStatus.user.email.split('@')[0]
                      : 'Cloud Sync'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 7-Tab Navigation */}
          <nav
            aria-label="Primary sections"
            className="-mb-px flex items-center gap-1 overflow-x-auto no-scrollbar pt-1"
          >
            {NAV_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'border-[var(--accent-lead)] text-[var(--text-primary)] font-semibold'
                      : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive
                        ? 'text-[var(--accent-lead)]'
                        : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-6">
        {children}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/80">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 text-[11px] text-[var(--text-muted)]">
          <span>CruxLab · Evidence-Based Climbing Telemetry</span>
          <span
            data-testid="app-version-meta"
            className="font-mono-telemetry text-[11px] text-[var(--text-secondary)]"
          >
            {formatAppVersionLabel(appMeta.version, appMeta.gitUpdatedAt)}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default Layout;
