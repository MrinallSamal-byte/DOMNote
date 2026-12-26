import { describe, expect, it } from 'vitest';
import { applyReply, readReply, tally, tallyText } from '../../src/core/result';
import type { Note } from '../../src/core/schema';
import { note } from './helpers';

const BRIEF = 'DN-7F3K-2';
const entry = (id: string, status = 'done', extra: object = {}) => ({
  id,
  status,
  files: ['a.tsx'],
  summary: 'Changed it.',
  ...extra,
});
const block = (results: unknown[], brief = BRIEF) =>
  `\`\`\`domnote-result\n${JSON.stringify({ brief, results }, null, 2)}\n\`\`\``;

const read = (input: string) => {
  const outcome = readReply(input);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.reply;
};

const sent = (count: number): Note[] =>
  Array.from({ length: count }, (_, i) =>
    note(i + 1, { status: 'sent', history: [{ at: '1', type: 'sent', briefId: BRIEF }] }),
  );

const apply = (notes: Note[], input: string) => {
  const reply = read(input);
  const applied = applyReply(notes, BRIEF, reply.entries, '2');
  const after = notes.map((n) => applied.changed.find((c) => c.id === n.id) ?? n);
  return { after, ignored: applied.ignored, tally: tallyText(tally(after, BRIEF)) };
};

describe('reading a reply', () => {
  it('finds the block inside a whole chat message, and takes the last one', () => {
    const message = `Here is what I did.\n\n\`\`\`ts\nconst a = { brief: 1 };\n\`\`\`\n\n${block([entry('N1', 'not_done')])}\n\nAnd the final one:\n\n${block([entry('N1')])}\n\nAnything else?`;
    expect(read(message).entries).toMatchObject([{ id: 'N1', status: 'done' }]);
  });

  it('reads a quoted block', () => {
    const quoted = block([entry('N1')])
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n');
    expect(read(quoted).brief).toBe(BRIEF);
  });

  it('falls back to a bare JSON object', () => {
    const message = `It's "done". ${JSON.stringify({ brief: BRIEF, results: [entry('N1')] })} Bye`;
    expect(read(message).entries).toHaveLength(1);
  });

  it.each([
    ['a block cut short', '```domnote-result\n{"brief":"DN-7F3K-2","results":[{"id":"N1","sta'],
    ['broken JSON', '```domnote-result\n{"brief": "DN-7F3K-2", results: [ }\n```'],
    ['no block at all', 'All done!'],
    ['an empty paste', ''],
    ['another shape', '{"brief": 7, "results": "all"}'],
  ])('refuses %s', (_, input) => {
    expect(readReply(input).ok).toBe(false);
  });

  it('refuses more than 200 results', () => {
    const many = Array.from({ length: 201 }, (_, i) => entry(`N${i + 1}`));
    expect(readReply(block(many))).toMatchObject({ ok: false });
  });

  it('copes with very long input quickly', () => {
    const noise = `${'{'.repeat(50_000)}"brief" {a} ${'word " '.repeat(200_000)}`;
    const started = performance.now();
    expect(read(`${noise}\n${block([entry('N1')])}`).entries).toHaveLength(1);
    expect(readReply(noise).ok).toBe(false);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('keeps script tags as plain text and limits sizes', () => {
    const reply = read(
      block([
        entry('N1', 'done', {
          summary: `<script>alert(1)</script>${'x'.repeat(5000)}`,
          files: Array(80).fill('f.ts'),
        }),
      ]),
    );
    expect(reply.entries[0]?.summary.startsWith('<script>alert(1)</script>')).toBe(true);
    expect(reply.entries[0]?.summary.length).toBe(2000);
    expect(reply.entries[0]?.files).toHaveLength(50);
  });

  it('accepts loose spellings of the number and the status', () => {
    const reply = read(
      block([{ id: 'n1', status: 'DONE' }, { id: 2, status: 'answered' }, { nonsense: true }]),
    );
    expect(reply.entries.map((e) => [e.id, e.status])).toEqual([
      ['N1', 'done'],
      ['N2', 'answered'],
    ]);
    expect(reply.unreadable).toBe(1);
  });
});

describe('applying a reply', () => {
  it('shows a left-out note as missed: 11 of 12 done, 1 missed', () => {
    const results = Array.from({ length: 12 }, (_, i) => entry(`N${i + 1}`)).filter(
      (e) => e.id !== 'N9',
    );
    const { after, tally: text } = apply(sent(12), block(results));
    expect(after.find((n) => n.number === 9)?.status).toBe('missed');
    expect(text).toBe('11 of 12 done, 1 missed');
  });

  it('treats an empty or unknown status as missed', () => {
    const { after } = apply(sent(2), block([entry('N1', ''), entry('N2', 'finished')]));
    expect(after.map((n) => n.status)).toEqual(['missed', 'missed']);
  });

  it('turns done on a question into answered', () => {
    const notes = sent(1).map((n) => ({ ...n, kind: 'ask' as const }));
    expect(apply(notes, block([entry('N1')])).after[0]?.status).toBe('answered');
  });

  it('keeps a question and lists unknown numbers as ignored', () => {
    const {
      after,
      ignored,
      tally: text,
    } = apply(
      sent(2),
      block([
        entry('N1', 'needs_answer', { question: 'Which blue?' }),
        entry('N2', 'not_done'),
        entry('N7'),
      ]),
    );
    expect(after.map((n) => n.status)).toEqual(['needs_answer', 'not_done']);
    expect(after[0]?.history.at(-1)).toMatchObject({ question: 'Which blue?' });
    expect(ignored).toEqual(['N7']);
    expect(text).toBe('0 of 2 done, 1 needs your answer, 1 not done');
  });

  it('replaces the first paste with the second, but not what the user decided', () => {
    const first = apply(sent(3), block([entry('N1'), entry('N2')])).after;
    const decided = first.map((n) => (n.number === 1 ? { ...n, status: 'accepted' as const } : n));
    const second = apply(
      decided,
      block([entry('N1', 'not_done'), entry('N2', 'not_done'), entry('N3')]),
    ).after;
    expect(second.map((n) => n.status)).toEqual(['accepted', 'not_done', 'done']);
    expect(second[1]?.history.filter((h) => h.type === 'result')).toHaveLength(1);
  });
});
