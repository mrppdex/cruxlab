import { Fragment, useMemo, type ReactNode } from 'react';
import {
  parseMarkdown,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
} from '../lib/markdown';

export interface MarkdownRendererProps {
  content: string;
  className?: string;
}

function renderInlineNodes(nodes: MarkdownInlineNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>;
      case 'br':
        return <br key={key} />;
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-[var(--text-primary)]">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case 'del':
        return (
          <del key={key} className="line-through text-[var(--text-muted)]">
            {renderInlineNodes(node.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono-telemetry text-[0.85em] text-[var(--text-primary)]"
          >
            {node.text}
          </code>
        );
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target={node.href.startsWith('#') ? undefined : '_blank'}
            rel={node.href.startsWith('#') ? undefined : 'noopener noreferrer'}
            className="font-medium text-[var(--accent-lead)] underline decoration-[var(--accent-lead-border)] underline-offset-2 hover:opacity-85"
          >
            {renderInlineNodes(node.children, key)}
          </a>
        );
    }
  });
}

function renderBlockNodes(blocks: MarkdownBlockNode[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, idx) => {
    const key = `${keyPrefix}-b${idx}`;
    switch (block.type) {
      case 'heading': {
        const children = renderInlineNodes(block.children, key);
        if (block.level === 1) {
          return (
            <h2
              key={key}
              className="font-display text-base font-bold tracking-tight text-[var(--text-primary)] pt-1"
            >
              {children}
            </h2>
          );
        }
        if (block.level === 2) {
          return (
            <h3
              key={key}
              className="font-display text-[15px] font-bold tracking-tight text-[var(--text-primary)] pt-1"
            >
              {children}
            </h3>
          );
        }
        if (block.level === 3) {
          return (
            <h4
              key={key}
              className="font-display text-sm font-bold text-[var(--text-primary)] pt-0.5"
            >
              {children}
            </h4>
          );
        }
        return (
          <h5
            key={key}
            className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] pt-0.5"
          >
            {children}
          </h5>
        );
      }

      case 'paragraph':
        return (
          <p key={key} className="leading-relaxed text-[var(--text-primary)]">
            {renderInlineNodes(block.children, key)}
          </p>
        );

      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={key}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
            className={`space-y-1 pl-5 leading-relaxed text-[var(--text-primary)] ${
              block.ordered ? 'list-decimal' : 'list-disc'
            }`}
          >
            {block.items.map((itemNodes, itemIdx) => (
              <li key={`${key}-i${itemIdx}`} className="pl-0.5 marker:text-[var(--text-muted)]">
                {renderInlineNodes(itemNodes, `${key}-i${itemIdx}`)}
              </li>
            ))}
          </ListTag>
        );
      }

      case 'blockquote':
        return (
          <blockquote
            key={key}
            className="border-l-2 border-[var(--accent-lead)] bg-[var(--bg-surface)]/70 pl-3 pr-2 py-1.5 rounded-r-lg space-y-1.5 text-[var(--text-secondary)]"
          >
            {renderBlockNodes(block.blocks, key)}
          </blockquote>
        );

      case 'code':
        return (
          <div
            key={key}
            className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            {block.language && (
              <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-1 font-mono-telemetry text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                {block.language}
              </div>
            )}
            <pre className="overflow-x-auto p-3 font-mono-telemetry text-xs leading-relaxed text-[var(--text-primary)]">
              <code>{block.code}</code>
            </pre>
          </div>
        );

      case 'table':
        return (
          <div
            key={key}
            className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]">
                  {block.headers.map((cell, cIdx) => {
                    const align = block.alignments[cIdx];
                    const alignClass =
                      align === 'right'
                        ? 'text-right'
                        : align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    return (
                      <th
                        key={`${key}-h${cIdx}`}
                        className={`px-3 py-2 font-semibold text-[var(--text-primary)] ${alignClass}`}
                      >
                        {renderInlineNodes(cell, `${key}-h${cIdx}`)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {block.rows.map((row, rIdx) => (
                  <tr key={`${key}-r${rIdx}`} className="hover:bg-[var(--bg-surface-hover)]/40">
                    {row.map((cell, cIdx) => {
                      const align = block.alignments[cIdx];
                      const alignClass =
                        align === 'right'
                          ? 'text-right'
                          : align === 'center'
                            ? 'text-center'
                            : 'text-left';
                      return (
                        <td
                          key={`${key}-r${rIdx}-c${cIdx}`}
                          className={`px-3 py-2 text-[var(--text-secondary)] ${alignClass}`}
                        >
                          {renderInlineNodes(cell, `${key}-r${rIdx}-c${cIdx}`)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'hr':
        return <hr key={key} className="border-t border-[var(--border-subtle)] my-2" />;
    }
  });
}

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
  const blocks = useMemo(() => parseMarkdown(content), [content]);

  return (
    <div className={`space-y-2.5 text-sm break-words ${className}`}>
      {renderBlockNodes(blocks, 'md')}
    </div>
  );
}

export default MarkdownRenderer;
