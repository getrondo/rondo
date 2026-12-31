import { isDefined } from '@rnw-community/shared';

import type { PollTextInterface } from '../../chat/interface/poll-text.interface.ts';

export const previewOf = ({ question, answers, descriptionText: description, route }: PollTextInterface): string =>
    [
        question,
        '',
        ...answers.map(answer => `▫️ ${answer}`),
        ...(isDefined(description) ? ['', description] : []),
        ...(isDefined(route) ? [`${route.label}: ${route.url}`] : [])
    ].join('\n');
