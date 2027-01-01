import { isDefined } from '@rnw-community/shared';

import { nameOf } from './name-of.util.ts';
import { recordText } from './record-text.util.ts';
import { scoreLabel } from './score-label.util.ts';
import { whatChanges } from './what-changes.util.ts';

import type { WaitingInterface } from '@rondo/board';
import type { LocaleEnum } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const changeText = (locale: LocaleEnum, view: GameViewInterface, { by, body }: WaitingInterface): string => {
    const name = nameOf(view, by);
    if (body.kind === 'remove') {
        const index = view.record.matches.findIndex(match => match.id === body.targetId);
        const match = view.record.matches[index];
        if (isDefined(match)) {
            return `${recordText(locale, 'wantsRemoval', { name, number: index + 1 })}\n${scoreLabel(locale, view, match)}`;
        }
    }

    return `${recordText(locale, 'wantsChange', { name })}\n${whatChanges(locale, view, body)}`;
};
