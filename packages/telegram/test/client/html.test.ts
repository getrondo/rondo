import { describe, expect, it } from 'bun:test';

import { escapeHtml, mentionHtml } from '../../src/index.ts';

describe('telegram html formatting', () => {
    it('escapes markup characters', () => {
        expect(escapeHtml('<b>"A" & B</b>')).toBe('&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;');
    });

    it('builds an escaped user mention', () => {
        expect(mentionHtml(42n, 'A<B')).toBe('<a href="tg://user?id=42">A&lt;B</a>');
    });
});
