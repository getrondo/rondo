import { expect, it } from '@effect/vitest';
import { mentionHtml } from '@rondo/telegram';

import { fitHtml } from '../../src/@generic/util/fit-html.util.ts';
import { fitNames } from '../../src/@generic/util/fit-names.util.ts';
import { plainText } from '../../src/@generic/util/plain-text.util.ts';

it('budgets visible names and the omitted count without splitting a mention or an entity', () => {
    const player = { displayName: '🧤<&>' };
    const link = mentionHtml(1n, player.displayName);
    const names = [player, player, player];
    expect(fitNames(names, 9, () => link)).toEqual([link, '+2']);
    expect(fitNames(names, 8, () => link)).toEqual(['+3']);
    expect(fitNames(names, 19, () => link)).toEqual([link, link, link]);
    const full = `<blockquote>${link.repeat(819)}</blockquote>`;
    expect(plainText(full)).toHaveLength(4095);
    expect(fitHtml(full)).toBe(full);
    const preview = `<blockquote>${link.repeat(600)}, +53</blockquote>`;
    const card = fitHtml(`${'a'.repeat(2000)}${preview}${'🧤'.repeat(100)}`);
    expect(card).toContain(preview);
    expect(plainText(card).length).toBeLessThanOrEqual(4096);
    expect(plainText(fitHtml(full + link))).toHaveLength(4096);
});
