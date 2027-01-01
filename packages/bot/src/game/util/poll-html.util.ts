import { isDefined } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import type { PollTextInterface } from '@rondo/core';

export const pollHtml = (poll: PollTextInterface): string => {
    const answers = poll.answers.map(answer => `▫️ ${escapeHtml(answer)}`).join('\n');

    return `<blockquote>${[escapeHtml(poll.question), ...(isDefined(poll.description) ? [poll.description] : []), answers].join('\n\n')}</blockquote>`;
};
