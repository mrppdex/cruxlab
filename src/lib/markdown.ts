/**
 * Zero-dependency, XSS-safe Markdown AST parser for CruxLab AI Coach replies.
 * Supports headings, paragraphs, bold, italic, strikethrough, inline code,
 * safe links (http/https/mailto), unordered & ordered lists, blockquotes,
 * fenced code blocks, GFM tables, and horizontal rules.
 */

export type MarkdownInlineNode =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: MarkdownInlineNode[] }
  | { type: 'em'; children: MarkdownInlineNode[] }
  | { type: 'del'; children: MarkdownInlineNode[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: MarkdownInlineNode[] }
  | { type: 'br' };

export type MarkdownBlockNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; children: MarkdownInlineNode[] }
  | { type: 'paragraph'; children: MarkdownInlineNode[] }
  | { type: 'list'; ordered: boolean; start: number; items: MarkdownInlineNode[][] }
  | { type: 'blockquote'; blocks: MarkdownBlockNode[] }
  | { type: 'code'; language: string; code: string }
  | {
      type: 'table';
      headers: MarkdownInlineNode[][];
      alignments: ('left' | 'center' | 'right' | null)[];
      rows: MarkdownInlineNode[][][];
    }
  | { type: 'hr' };

export function isSafeMarkdownHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;
  try {
    const url = new URL(trimmed, 'https://example.invalid');
    const scheme = url.protocol.toLowerCase();
    // Reject protocol-relative or relative URLs that didn't explicitly start with http/https/mailto
    if (!/^(https?:|mailto:)/i.test(trimmed)) return false;
    return scheme === 'http:' || scheme === 'https:' || scheme === 'mailto:';
  } catch {
    return false;
  }
}

export function parseInlineMarkdown(input: string): MarkdownInlineNode[] {
  const nodes: MarkdownInlineNode[] = [];
  let i = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const prev = nodes[nodes.length - 1];
    if (prev && prev.type === 'text') {
      prev.text += text;
    } else {
      nodes.push({ type: 'text', text });
    }
  };

  while (i < input.length) {
    // Hard line break
    if (input[i] === '\n') {
      nodes.push({ type: 'br' });
      i += 1;
      continue;
    }

    // Backslash escape for common markdown punctuation
    if (input[i] === '\\' && i + 1 < input.length && /[\\`*_{}[\]()#+\-.!~|]/.test(input[i + 1])) {
      pushText(input[i + 1]);
      i += 2;
      continue;
    }

    // Inline code: `...`
    if (input[i] === '`') {
      const end = input.indexOf('`', i + 1);
      if (end > i + 1) {
        nodes.push({ type: 'code', text: input.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Link: [label](url)
    if (input[i] === '[') {
      const closeBracket = input.indexOf(']', i + 1);
      if (closeBracket > i + 1 && input[closeBracket + 1] === '(') {
        const closeParen = input.indexOf(')', closeBracket + 2);
        if (closeParen > closeBracket + 2) {
          const label = input.slice(i + 1, closeBracket);
          const href = input.slice(closeBracket + 2, closeParen).trim();
          if (isSafeMarkdownHref(href)) {
            nodes.push({
              type: 'link',
              href,
              children: parseInlineMarkdown(label),
            });
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // Strong: **...** or __...__
    if (
      (input[i] === '*' && input[i + 1] === '*') ||
      (input[i] === '_' && input[i + 1] === '_')
    ) {
      const delim = input.slice(i, i + 2);
      const end = input.indexOf(delim, i + 2);
      if (end > i + 2) {
        const inner = input.slice(i + 2, end);
        if (inner.trim().length > 0) {
          nodes.push({ type: 'strong', children: parseInlineMarkdown(inner) });
          i = end + 2;
          continue;
        }
      }
    }

    // Strikethrough: ~~...~~
    if (input[i] === '~' && input[i + 1] === '~') {
      const end = input.indexOf('~~', i + 2);
      if (end > i + 2) {
        const inner = input.slice(i + 2, end);
        if (inner.trim().length > 0) {
          nodes.push({ type: 'del', children: parseInlineMarkdown(inner) });
          i = end + 2;
          continue;
        }
      }
    }

    // Emphasis: *...* or _..._ (avoid matching mid-word snake_case underscores)
    if (input[i] === '*' || input[i] === '_') {
      const ch = input[i];
      const prevChar = i > 0 ? input[i - 1] : '';
      const nextChar = input[i + 1] ?? '';
      const canOpen =
        nextChar !== '' &&
        !/\s/.test(nextChar) &&
        (ch === '*' || !/[a-zA-Z0-9]/.test(prevChar));
      if (canOpen) {
        let end = i + 1;
        while (end < input.length) {
          const idx = input.indexOf(ch, end);
          if (idx === -1) break;
          const beforeClose = input[idx - 1];
          const afterClose = input[idx + 1] ?? '';
          const validClose =
            !/\s/.test(beforeClose) &&
            (ch === '*' || !/[a-zA-Z0-9]/.test(afterClose));
          if (validClose && idx > i + 1) {
            nodes.push({
              type: 'em',
              children: parseInlineMarkdown(input.slice(i + 1, idx)),
            });
            i = idx + 1;
            end = -2;
            break;
          }
          end = idx + 1;
        }
        if (end === -2) continue;
      }
    }

    pushText(input[i]);
    i += 1;
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableAlignments(line: string): ('left' | 'center' | 'right' | null)[] | null {
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const aligns: ('left' | 'center' | 'right' | null)[] = [];
  for (const cell of cells) {
    if (!/^:?-{3,}:?$/.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) aligns.push('center');
    else if (right) aligns.push('right');
    else if (left) aligns.push('left');
    else aligns.push(null);
  }
  return aligns;
}

function isHorizontalRule(line: string): boolean {
  return /^\s*(?:[-*_]\s*){3,}$/.test(line);
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4; text: string } | null {
  const m = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
  if (!m) return null;
  const rawLevel = m[1].length;
  const level = Math.min(4, Math.max(1, rawLevel)) as 1 | 2 | 3 | 4;
  return { level, text: m[2] };
}

function matchUnorderedItem(line: string): string | null {
  const m = line.match(/^\s*[-*+]\s+(.+)$/);
  return m ? m[1] : null;
}

function matchOrderedItem(line: string): { num: number; text: string } | null {
  const m = line.match(/^\s*(\d+)[.)]\s+(.+)$/);
  return m ? { num: Number(m[1]), text: m[2] } : null;
}

export function parseMarkdown(markdown: string): MarkdownBlockNode[] {
  const normalized = String(markdown || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlockNode[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Skip empty lines
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block: ```lang
    const fenceMatch = line.match(/^\s*```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing ```
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading
    const heading = matchHeading(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading.level,
        children: parseInlineMarkdown(heading.text),
      });
      i += 1;
      continue;
    }

    // GFM Table: header row + separator row
    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-')) {
      const alignments = parseTableAlignments(lines[i + 1]);
      if (alignments) {
        const headerCells = splitTableRow(line);
        const rows: MarkdownInlineNode[][][] = [];
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          const rowCells = splitTableRow(lines[i]);
          rows.push(rowCells.map((c) => parseInlineMarkdown(c)));
          i += 1;
        }
        blocks.push({
          type: 'table',
          headers: headerCells.map((c) => parseInlineMarkdown(c)),
          alignments,
          rows,
        });
        continue;
      }
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push({
        type: 'blockquote',
        blocks: parseMarkdown(quoteLines.join('\n')),
      });
      continue;
    }

    // Unordered list
    const ulFirst = matchUnorderedItem(line);
    if (ulFirst !== null) {
      const items: MarkdownInlineNode[][] = [];
      while (i < lines.length) {
        const itemText = matchUnorderedItem(lines[i]);
        if (itemText === null) break;
        const itemLines = [itemText];
        i += 1;
        // Continuation lines indented by 2+ spaces that are not new list items
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i]) &&
          matchUnorderedItem(lines[i]) === null &&
          matchOrderedItem(lines[i]) === null
        ) {
          itemLines.push(lines[i].trim());
          i += 1;
        }
        items.push(parseInlineMarkdown(itemLines.join('\n')));
      }
      blocks.push({ type: 'list', ordered: false, start: 1, items });
      continue;
    }

    // Ordered list
    const olFirst = matchOrderedItem(line);
    if (olFirst !== null) {
      const items: MarkdownInlineNode[][] = [];
      const start = olFirst.num || 1;
      while (i < lines.length) {
        const item = matchOrderedItem(lines[i]);
        if (item === null) break;
        const itemLines = [item.text];
        i += 1;
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i]) &&
          matchUnorderedItem(lines[i]) === null &&
          matchOrderedItem(lines[i]) === null
        ) {
          itemLines.push(lines[i].trim());
          i += 1;
        }
        items.push(parseInlineMarkdown(itemLines.join('\n')));
      }
      blocks.push({ type: 'list', ordered: true, start, items });
      continue;
    }

    // Paragraph (consume until blank line or next block construct)
    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !isHorizontalRule(lines[i]) &&
      !matchHeading(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      matchUnorderedItem(lines[i]) === null &&
      matchOrderedItem(lines[i]) === null &&
      !(lines[i].includes('|') && i + 1 < lines.length && parseTableAlignments(lines[i + 1]) !== null)
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      children: parseInlineMarkdown(paraLines.join('\n')),
    });
  }

  return blocks;
}
