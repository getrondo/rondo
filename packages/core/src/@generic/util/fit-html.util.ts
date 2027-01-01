import { escapeHtml } from '@rondo/telegram';

import { plainText } from './plain-text.util.ts';

const closing = '</blockquote>';

// An oversized single field (e.g. an imported address) may itself be wrapped in a link
export const fitHtml = (html: string, limit = 4096): string => {
    if (html.length <= limit) {
        return html;
    }
    const visible = plainText(html, false);
    if (visible.length <= limit) {
        return html;
    }
    // A long list of destinations must leave the approved group preview intact
    const start = html.indexOf('<blockquote>');
    const close = html.indexOf(closing, start);
    if (start !== -1 && close !== -1) {
        const quote = html.slice(start, close + closing.length);
        const room = limit - plainText(quote, false).length;
        if (room >= 4) {
            const before = html.slice(0, start);
            const after = html.slice(close + closing.length);
            const prefix = fitHtml(before, Math.max(2, room - plainText(after, false).length));
            return prefix + quote + fitHtml(after, room - plainText(prefix, false).length);
        }
    }
    const end = (visible.codePointAt(limit - 2) ?? 0) > 65_535 ? limit - 2 : limit - 1;
    return escapeHtml(`${visible.slice(0, end)}…`);
};
