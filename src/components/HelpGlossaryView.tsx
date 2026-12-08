import { useId, useMemo, useState } from 'react';
import { BookMarked, HelpCircle, Lightbulb, Search, X } from 'lucide-react';
import {
  GLOSSARY_CATEGORIES,
  GLOSSARY_LIST,
  searchGlossaryEntries,
  type GlossaryCategory,
} from '../data/glossary';

const CATEGORY_LABELS: Record<GlossaryCategory, string> = Object.fromEntries(
  GLOSSARY_CATEGORIES.map((c) => [c.id, c.label]),
) as Record<GlossaryCategory, string>;

const CATEGORY_BADGE_STYLES: Record<GlossaryCategory, string> = {
  load_recovery:
    'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]',
  finger_strength:
    'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)]',
  safety_physiology:
    'border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]',
  grades_comp:
    'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] text-[var(--accent-warning)]',
  planning:
    'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]',
  coach_crosslab:
    'border-[var(--border-strong)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]',
};

export function HelpGlossaryView() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GlossaryCategory | 'all'>('all');
  const searchInputId = useId();

  const filtered = useMemo(
    () => searchGlossaryEntries(query, category),
    [query, category],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<GlossaryCategory | 'all', number> = {
      all: GLOSSARY_LIST.length,
      load_recovery: 0,
      finger_strength: 0,
      safety_physiology: 0,
      grades_comp: 0,
      planning: 0,
      coach_crosslab: 0,
    };
    for (const entry of GLOSSARY_LIST) {
      counts[entry.category] += 1;
    }
    return counts;
  }, []);

  const quickAbbreviations = useMemo(
    () =>
      GLOSSARY_LIST.filter((e) => e.abbreviation && e.abbreviation.length <= 8).slice(0, 18),
    [],
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="telemetry-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              <span>CruxLab Plain-English Guide</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Help &amp; Complete Glossary of Terms &amp; Abbreviations
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-3xl">
              Every climbing science metric, acronym, grade system, and training concept used in
              CruxLab — explained in simple, everyday language with practical tips on how to read
              each number.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2 self-start lg:self-center">
            <BookMarked className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
            <div className="text-xs">
              <span className="font-mono-telemetry font-bold text-[var(--text-primary)]">
                {GLOSSARY_LIST.length}
              </span>{' '}
              <span className="text-[var(--text-secondary)]">terms &amp; abbreviations</span>
            </div>
          </div>
        </div>

        {/* Search Input */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="relative">
            <label htmlFor={searchInputId} className="sr-only">
              Search terms and abbreviations
            </label>
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any term or abbreviation (e.g. ACWR, RFD, PHV, W', sRPE, REDs, IRCRA, BYOK, pulley)…"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] pl-10 pr-10 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-lead)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Category Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter glossary by category">
            <button
              type="button"
              onClick={() => setCategory('all')}
              aria-pressed={category === 'all'}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                category === 'all'
                  ? 'border-[var(--accent-lead)] bg-[var(--accent-lead)] text-white font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>All</span>
              <span className="font-mono-telemetry text-[10px] opacity-80">
                {categoryCounts.all}
              </span>
            </button>

            {GLOSSARY_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--accent-lead)] bg-[var(--accent-lead)] text-white font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span className="font-mono-telemetry text-[10px] opacity-80">
                    {categoryCounts[cat.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Quick Abbreviation Chips */}
          {!query && category === 'all' && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)] mr-1">
                Quick Lookup:
              </span>
              {quickAbbreviations.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setQuery(entry.abbreviation ?? entry.term)}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-lead-border)] hover:bg-[var(--accent-lead-soft)] hover:text-[var(--accent-lead)] px-2 py-0.5 font-mono-telemetry text-[11px] font-semibold text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  {entry.abbreviation}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Live Result Summary */}
      <div className="flex items-center justify-between px-1 text-xs text-[var(--text-muted)]">
        <span role="status" aria-live="polite">
          Showing{' '}
          <strong className="font-mono-telemetry text-[var(--text-primary)]">
            {filtered.length}
          </strong>{' '}
          of {GLOSSARY_LIST.length} terms
          {query.trim() ? ` matching “${query.trim()}”` : ''}
          {category !== 'all' ? ` in ${CATEGORY_LABELS[category]}` : ''}
        </span>
        {(query || category !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('all');
            }}
            className="font-semibold text-[var(--accent-lead)] hover:underline cursor-pointer"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* Glossary Cards Grid */}
      {filtered.length === 0 ? (
        <section className="telemetry-card p-10 text-center space-y-3">
          <p className="font-display text-base font-bold text-[var(--text-primary)]">
            No matching terms found
          </p>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Try searching a shorter keyword or abbreviation like{' '}
            <code className="font-mono-telemetry">ACWR</code>,{' '}
            <code className="font-mono-telemetry">RFD</code>,{' '}
            <code className="font-mono-telemetry">PHV</code>,{' '}
            <code className="font-mono-telemetry">REDs</code>, or{' '}
            <code className="font-mono-telemetry">pulley</code>.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('all');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-lead)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
          >
            Show All {GLOSSARY_LIST.length} Terms
          </button>
        </section>
      ) : (
        <section
          aria-label="Glossary entries"
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          {filtered.map((entry) => (
            <article
              key={entry.id}
              className="telemetry-card p-4 sm:p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.abbreviation && (
                        <span className="inline-flex items-center rounded-md border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2 py-0.5 font-mono-telemetry text-xs font-bold text-[var(--accent-lead)]">
                          {entry.abbreviation}
                        </span>
                      )}
                      <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                        {entry.term}
                      </h2>
                    </div>
                    <p className="text-xs font-medium text-[var(--text-muted)]">
                      {entry.standsFor}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CATEGORY_BADGE_STYLES[entry.category]}`}
                  >
                    {CATEGORY_LABELS[entry.category]}
                  </span>
                </div>

                <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]">
                  {entry.teenMeaning}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2.5 flex items-start gap-2">
                <Lightbulb
                  className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[var(--accent-boulder)]"
                  aria-hidden="true"
                />
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  <strong className="font-semibold text-[var(--text-primary)]">
                    How to read it:{' '}
                  </strong>
                  {entry.howToRead}
                </p>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

export default HelpGlossaryView;
