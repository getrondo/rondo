import { isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { fitHtml, plainText } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';

// The notice follows a blank line. Give it the same protection as a quoted preview on a card
export const proposalText = (summary: string, outcome = '') => {
    // A delegated request also needs its sender and destinations
    const limit = isNotEmptyString(outcome) ? 4096 : 3500;
    const suffix = isNotEmptyString(outcome) && isNotEmptyString(summary) ? `\n\n${outcome}` : outcome;
    if (suffix.length > limit - 2) {
        return plainText(fitHtml(escapeHtml(outcome), limit), false);
    }
    const [heading = '', ...notice] = escapeHtml(summary).split('\n\n');
    const quoted = isNotEmptyArray(notice) ? `${heading}<blockquote>\n\n${notice.join('\n\n')}</blockquote>` : heading;
    return plainText(fitHtml(quoted, limit - suffix.length), false) + suffix;
};
