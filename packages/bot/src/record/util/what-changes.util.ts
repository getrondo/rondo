import { isDefined } from '@rnw-community/shared';

import { currentText } from './current-text.util.ts';
import { nameOf } from './name-of.util.ts';
import { wantedText } from './wanted-text.util.ts';

import type { LocaleEnum, EntryBodySchema } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const whatChanges = (locale: `${LocaleEnum}`, view: GameViewInterface, body: typeof EntryBodySchema.Type): string => {
    if (body.kind === 'total') {
        return `${nameOf(view, body.playerId)} ⚽ ${view.record.totals.get(body.playerId) ?? 0} → ${body.goals}`;
    }

    const change = [currentText(locale, view, body), wantedText(locale, view, body)].filter(part => isDefined(part)).join(' → ');

    return body.kind === 'winner' ? `🏆 ${change}` : change;
};
