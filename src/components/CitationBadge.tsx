import { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ExternalLink, FlaskConical, X } from 'lucide-react';
import { RESEARCH_LIBRARY } from '../data/researchLibrary';
import type { ResearchCategory, ResearchStudy } from '../types/climbing';

export interface CitationBadgeProps {
  studyId?: string;
  study?: ResearchStudy;
  label?: string;
  compact?: boolean;
  className?: string;
}

const CATEGORY_LABELS: Record<ResearchCategory, string> = {
  finger_strength: 'Finger Strength',
  critical_force: 'Critical Force',
  energy_systems: 'Energy Systems',
  youth_safety: 'Youth Safety',
  female_physiology: 'Female Physiology',
  periodization_stats: 'Periodization & Stats',
  competition: 'Competition',
};

function formatShortCitation(study: ResearchStudy): string {
  const firstAuthor = study.authors.split(',')[0]?.trim().split(' ')[0] || study.authors;
  return `${firstAuthor} (${study.year})`;
}

export function CitationBadge({
  studyId,
  study: studyProp,
  label,
  compact = false,
  className = '',
}: CitationBadgeProps) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const study =
    studyProp ?? (studyId ? RESEARCH_LIBRARY.find((item) => item.id === studyId) : undefined);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!study) {
    if (!studyId) return null;
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-mono-telemetry text-[var(--text-muted)] ${className}`}
      >
        <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{label ?? studyId}</span>
      </span>
    );
  }

  const displayLabel = label ?? formatShortCitation(study);
  const href = study.doiOrUrl.startsWith('http')
    ? study.doiOrUrl
    : `https://doi.org/${study.doiOrUrl.replace(/^doi:\s*/i, '')}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`View citation details for ${study.authors} (${study.year})`}
        className={`inline-flex items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] hover:border-[var(--accent-lead)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-lead)] ${
          compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
        } font-medium ${className}`}
      >
        <BookOpen className="h-3 w-3 shrink-0 text-[var(--accent-lead)]" aria-hidden="true" />
        <span className="font-mono-telemetry">{displayLabel}</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            setOpen(false);
          }
        }}
        className="m-auto max-w-xl w-[calc(100%-2rem)] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-0 shadow-[var(--shadow-elevated)] backdrop:bg-black/60 backdrop:backdrop-blur-xs"
      >
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-lead-soft)] border border-[var(--accent-lead-border)] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-lead)]">
                  <FlaskConical className="h-3 w-3" aria-hidden="true" />
                  {CATEGORY_LABELS[study.category]}
                </span>
                <span className="text-xs font-mono-telemetry text-[var(--text-muted)]">
                  {study.year}
                </span>
              </div>
              <h2 id={titleId} className="font-display text-lg font-semibold leading-snug">
                {study.title}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {study.authors} · <span className="italic">{study.journal}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close citation dialog"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <div className="rounded-xl bg-[var(--bg-surface-muted)] p-3.5 border border-[var(--border-subtle)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Key Finding
              </div>
              <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                {study.keyFinding}
              </p>
            </div>

            <div className="rounded-xl bg-[var(--accent-optimal-soft)] p-3.5 border border-[var(--accent-optimal-border)]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-optimal)] mb-1">
                Statistical Takeaway
              </div>
              <p className="text-sm leading-relaxed font-medium text-[var(--text-primary)]">
                {study.statisticalTakeaway}
              </p>
            </div>

            {study.protocolSummary && (
              <div className="rounded-xl bg-[var(--bg-surface-elevated)] p-3.5 border border-[var(--border-subtle)]">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Protocol Summary
                </div>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {study.protocolSummary}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
            <span className="text-xs font-mono-telemetry text-[var(--text-muted)] truncate max-w-[65%]">
              ID: {study.id}
            </span>
            <div className="flex items-center gap-2">
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-lead)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity"
              >
                <span>Open Source / DOI</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}

export default CitationBadge;
