import { describe, expect, it } from 'vitest';
import { isSafeMarkdownHref, parseInlineMarkdown, parseMarkdown } from '../markdown';

describe('Markdown parser for AI Coach', () => {
  it('parses headings, paragraphs, bold, italic, strikethrough, and inline code', () => {
    const md = [
      '## Weekly Adjustment',
      '',
      'Keep **EWMA ACWR** under *1.30* and avoid ~~full_crimp_max~~ `full_crimp` hangs.',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({
      type: 'heading',
      level: 2,
      children: [{ type: 'text', text: 'Weekly Adjustment' }],
    });
    expect(blocks[1].type).toBe('paragraph');
    if (blocks[1].type === 'paragraph') {
      expect(blocks[1].children).toEqual([
        { type: 'text', text: 'Keep ' },
        { type: 'strong', children: [{ type: 'text', text: 'EWMA ACWR' }] },
        { type: 'text', text: ' under ' },
        { type: 'em', children: [{ type: 'text', text: '1.30' }] },
        { type: 'text', text: ' and avoid ' },
        { type: 'del', children: [{ type: 'text', text: 'full_crimp_max' }] },
        { type: 'text', text: ' ' },
        { type: 'code', text: 'full_crimp' },
        { type: 'text', text: ' hangs.' },
      ]);
    }
  });

  it('does not italicize snake_case identifiers', () => {
    const nodes = parseInlineMarkdown('Use get_athlete_telemetry and half_crimp grip');
    expect(nodes).toEqual([
      { type: 'text', text: 'Use get_athlete_telemetry and half_crimp grip' },
    ]);
  });

  it('parses unordered lists, ordered lists, blockquotes, horizontal rules, and fenced code blocks', () => {
    const md = [
      '- Warm up 15 min',
      '- Keep **RPE <= 7.5**',
      '',
      '1. Half-crimp 7s hang',
      '2. Rest 3 min',
      '',
      '> Protect A2 pulleys during Amber days.',
      '',
      '---',
      '',
      '```json',
      '{"acwr": 1.15}',
      '```',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual(['list', 'list', 'blockquote', 'hr', 'code']);
    if (blocks[0].type === 'list') {
      expect(blocks[0].ordered).toBe(false);
      expect(blocks[0].items).toHaveLength(2);
    }
    if (blocks[1].type === 'list') {
      expect(blocks[1].ordered).toBe(true);
      expect(blocks[1].items).toHaveLength(2);
    }
    if (blocks[4].type === 'code') {
      expect(blocks[4].language).toBe('json');
      expect(blocks[4].code).toBe('{"acwr": 1.15}');
    }
  });

  it('parses GFM tables with alignments', () => {
    const md = [
      '| Metric | Value | Status |',
      '| :--- | :---: | ---: |',
      '| Total ACWR | 1.12 | **Optimal** |',
      '| Finger ACWR | 1.41 | Caution |',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type).toBe('table');
    if (blocks[0].type === 'table') {
      expect(blocks[0].alignments).toEqual(['left', 'center', 'right']);
      expect(blocks[0].headers).toHaveLength(3);
      expect(blocks[0].rows).toHaveLength(2);
    }
  });

  it('allows safe https/http/mailto links and rejects javascript/data URLs', () => {
    expect(isSafeMarkdownHref('https://doi.org/10.1136/bjsports-2023')).toBe(true);
    expect(isSafeMarkdownHref('mailto:coach@example.com')).toBe(true);
    expect(isSafeMarkdownHref('javascript:alert(1)')).toBe(false);
    expect(isSafeMarkdownHref('data:text/html,<script>alert(1)</script>')).toBe(false);

    const safe = parseInlineMarkdown('See [IOC 2023](https://example.com/reds)');
    expect(safe.some((n) => n.type === 'link')).toBe(true);

    const unsafe = parseInlineMarkdown('Bad [click](javascript:alert(1))');
    expect(unsafe.some((n) => n.type === 'link')).toBe(false);
  });
});
