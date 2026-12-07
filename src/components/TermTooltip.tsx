import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle } from 'lucide-react';
import { getGlossaryTerm, type GlossaryTermId } from '../data/glossary';

export interface TermTooltipProps {
  termId: GlossaryTermId;
  children?: ReactNode;
  className?: string;
  showIcon?: boolean;
}

interface TooltipCoords {
  left: number;
  top: number;
}

const TOOLTIP_WIDTH = 320;
const DEFAULT_TOOLTIP_HEIGHT = 240;
const VIEWPORT_PADDING = 12;
const TOOLTIP_GAP = 8;
const FLIP_THRESHOLD_PX = 250;

export function TermTooltip({
  termId,
  children,
  className = '',
  showIcon = false,
}: TermTooltipProps) {
  const entry = getGlossaryTerm(termId);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords>({
    left: VIEWPORT_PADDING,
    top: VIEWPORT_PADDING,
  });
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const tooltipId = useId();

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const tooltipHeight = tooltipRef.current?.offsetHeight ?? DEFAULT_TOOLTIP_HEIGHT;

    const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - TOOLTIP_WIDTH - VIEWPORT_PADDING);
    const centeredLeft = rect.left + rect.width / 2 - TOOLTIP_WIDTH / 2;
    const clampedLeft = Math.min(maxLeft, Math.max(VIEWPORT_PADDING, centeredLeft));

    const availableAbove = rect.top;
    const availableBelow = window.innerHeight - rect.bottom;
    const wouldClipTop = rect.top - tooltipHeight - TOOLTIP_GAP < VIEWPORT_PADDING;
    const placeBelow =
      (rect.top < FLIP_THRESHOLD_PX || wouldClipTop) &&
      (availableBelow > availableAbove || wouldClipTop);

    const rawTop = placeBelow
      ? rect.bottom + TOOLTIP_GAP
      : rect.top - tooltipHeight - TOOLTIP_GAP;
    const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - tooltipHeight - VIEWPORT_PADDING);
    const clampedTop = Math.min(maxTop, Math.max(VIEWPORT_PADDING, rawTop));

    setCoords((prev) =>
      prev.left === clampedLeft && prev.top === clampedTop
        ? prev
        : { left: clampedLeft, top: clampedTop },
    );
  }, []);

  const handleOpen = useCallback(() => {
    updatePosition();
    setOpen(true);
  }, [updatePosition]);

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    const onScrollOrResize = () => {
      updatePosition();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, updatePosition]);

  if (!entry) {
    return <span className={className}>{children}</span>;
  }

  return (
    <>
      <span
        ref={triggerRef}
        tabIndex={0}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={handleOpen}
        onMouseLeave={handleClose}
        onFocus={handleOpen}
        onBlur={handleClose}
        className={`border-b border-dotted border-[var(--accent-lead)]/70 cursor-help inline-flex items-center gap-1 rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-lead)] ${className}`}
      >
        <span>{children ?? entry.term}</span>
        {showIcon && (
          <HelpCircle
            className="h-3 w-3 shrink-0 text-[var(--accent-lead)] opacity-80"
            aria-hidden="true"
          />
        )}
      </span>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            id={tooltipId}
            role="tooltip"
            style={{
              position: 'fixed',
              zIndex: 9999,
              pointerEvents: 'none',
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              width: `${TOOLTIP_WIDTH}px`,
              maxWidth: 'calc(100vw - 24px)',
            }}
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-left text-[var(--text-primary)] shadow-[var(--shadow-elevated)]"
          >
            <div className="space-y-2">
              <div>
                <div className="font-display text-xs font-bold text-[var(--text-primary)]">
                  {entry.term}
                </div>
                <div className="text-[11px] font-medium text-[var(--accent-lead)] leading-snug">
                  Stands for: {entry.standsFor}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {entry.teenMeaning}
              </p>

              <div className="rounded-lg border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] px-2.5 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-optimal)] mb-0.5">
                  How to read it
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--text-primary)]">
                  {entry.howToRead}
                </p>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export default TermTooltip;
