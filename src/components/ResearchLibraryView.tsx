import { useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Filter, FlaskConical, Search } from 'lucide-react';
import { RESEARCH_LIBRARY } from '../data/researchLibrary';
import type { ResearchCategory, ResearchStudy } from '../types/climbing';
import { CitationBadge } from './CitationBadge';
import { TermTooltip } from './TermTooltip';

const CATEGORY_META: { id: 'all' | ResearchCategory; label: string }[] = [
  { id: 'all', label: 'All Studies' },
  { id: 'finger_strength', label: 'Finger Strength' },
  { id: 'critical_force', label: 'Critical Force' },
  { id: 'energy_systems', label: 'Energy Systems' },
  { id: 'youth_safety', label: 'Youth Safety' },
  { id: 'female_physiology', label: 'Female Physiology' },
  { id: 'periodization_stats', label: 'Periodization & Stats' },
  { id: 'competition', label: 'Competition' },
];

const CATEGORY_BADGE_MAP: Record<ResearchCategory, string> = {
  finger_strength: 'bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)] border-[var(--accent-boulder-border)]',
  critical_force: 'bg-[var(--accent-lead-soft)] text-[var(--accent-lead)] border-[var(--accent-lead-border)]',
  energy_systems: 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)] border-[var(--accent-optimal-border)]',
  youth_safety: 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)] border-[var(--accent-risk-border)]',
  female_physiology: 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]',
  periodization_stats: 'bg-[var(--accent-lead-soft)] text-[var(--accent-lead)] border-[var(--accent-lead-border)]',
  competition: 'bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)] border-[var(--accent-boulder-border)]',
};

function getStudyHref(study: ResearchStudy): string {
  return study.doiOrUrl.startsWith('http')
    ? study.doiOrUrl
    : `https://doi.org/${study.doiOrUrl.replace(/^doi:\s*/i, '')}`;
}

export function ResearchLibraryView() {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | ResearchCategory>('all');

  const filteredStudies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return RESEARCH_LIBRARY.filter((study) => {
      if (selectedCategory !== 'all' && study.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        study.title.toLowerCase().includes(q) ||
        study.authors.toLowerCase().includes(q) ||
        study.journal.toLowerCase().includes(q) ||
        study.keyFinding.toLowerCase().includes(q) ||
        study.statisticalTakeaway.toLowerCase().includes(q) ||
        String(study.year).includes(q)
      );
    });
  }, [query, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: RESEARCH_LIBRARY.length };
    for (const study of RESEARCH_LIBRARY) {
      counts[study.category] = (counts[study.category] ?? 0) + 1;
    }
    return counts;
  }, []);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="telemetry-card p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>Peer-Reviewed Evidence Base</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Climbing Science Research Library
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
              Every training prescription,{' '}
              <TermTooltip termId="critical_force">critical-force</TermTooltip> model, youth{' '}
              <TermTooltip termId="phv">PHV</TermTooltip> guardrail, and regression norm in
              CruxLab is anchored to published climbing and sports science literature.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-2.5 text-right">
              <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Indexed Studies
              </div>
              <div className="font-mono-telemetry text-xl font-bold text-[var(--text-primary)]">
                {filteredStudies.length}
                <span className="text-xs font-normal text-[var(--text-muted)]">
                  {' '}
                  / {RESEARCH_LIBRARY.length}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Search & Category Filters */}
        <div className="mt-5 space-y-3 border-t border-[var(--border-subtle)] pt-4">
          <div className="relative">
            <label htmlFor="research-search" className="sr-only">
              Search studies by author, title, journal, or finding
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              id="research-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by author, year, title, statistical finding, or protocol..."
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] pl-10 pr-4 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-lead)] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter by research category">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] mr-1">
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              Category:
            </span>
            {CATEGORY_META.map((cat) => {
              const active = selectedCategory === cat.id;
              const count = categoryCounts[cat.id] ?? 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent-lead)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className="font-mono-telemetry text-[10px] opacity-80">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Results Grid */}
      {filteredStudies.length === 0 ? (
        <div className="telemetry-card p-8 text-center space-y-2">
          <FlaskConical className="h-8 w-8 mx-auto text-[var(--text-muted)]" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold">No matching studies</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Try clearing your search query or selecting &ldquo;All Studies&rdquo;.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredStudies.map((study) => {
            const catLabel =
              CATEGORY_META.find((c) => c.id === study.category)?.label ?? study.category;
            return (
              <article
                key={study.id}
                className="telemetry-card p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${CATEGORY_BADGE_MAP[study.category]}`}
                    >
                      {catLabel}
                    </span>
                    <CitationBadge study={study} compact />
                  </div>

                  <div>
                    <h2 className="font-display text-base font-semibold leading-snug text-[var(--text-primary)]">
                      {study.title}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      {study.authors} ({study.year}) ·{' '}
                      <span className="italic">{study.journal}</span>
                    </p>
                  </div>

                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    {study.keyFinding}
                  </p>

                  <div className="rounded-xl border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-optimal)] mb-0.5">
                      Statistical Takeaway
                    </div>
                    <p className="text-xs sm:text-sm font-medium text-[var(--text-primary)] leading-relaxed">
                      {study.statisticalTakeaway}
                    </p>
                  </div>

                  {study.protocolSummary && (
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      <span className="font-semibold text-[var(--text-secondary)]">Protocol: </span>
                      {study.protocolSummary}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
                  <span className="text-[11px] font-mono-telemetry text-[var(--text-muted)] truncate">
                    {study.doiOrUrl}
                  </span>
                  <a
                    href={getStudyHref(study)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--accent-lead)] hover:underline"
                  >
                    <span>View DOI / PubMed</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default ResearchLibraryView;
