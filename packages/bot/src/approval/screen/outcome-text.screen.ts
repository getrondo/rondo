import { isNotEmptyString } from '@rnw-community/shared';
import { text } from '@rondo/core';

import { failureText } from '../../@generic/util/failure-text.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { staysOpen } from '../util/stays-open.util.ts';

import type { DecisionOutcomeType } from '../type/decision-outcome.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const outcomeText = (locale: LocaleEnum, outcome: DecisionOutcomeType): string => {
    const prefix = 'summary' in outcome && isNotEmptyString(outcome.summary) ? `${outcome.summary}\n\n` : '';
    switch (outcome._tag) {
        case 'done': {
            return `${prefix}${text(locale, 'done')}${staysOpen(locale, outcome.openIn)}`;
        }
        case 'failed': {
            return `${prefix}${failureText(locale, outcome.failure).text}`;
        }
        case 'unheard': {
            return menuText(locale, 'requestUndelivered');
        }
        case 'rejected': {
            return text(locale, 'rejected');
        }
        case 'awaiting':
        case 'missing':
        case 'expired': {
            return text(locale, 'expired');
        }
        default: {
            return outcome satisfies never;
        }
    }
};
