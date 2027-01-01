import { text } from '@rondo/core';

import { failureText } from '../../@generic/util/failure-text.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { proposalText } from '../../@generic/util/proposal-text.util.ts';
import { staysOpen } from '../util/stays-open.util.ts';

import type { DecisionOutcomeType } from '../type/decision-outcome.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

export const outcomeText = (locale: LocaleEnum, outcome: DecisionOutcomeType, asked: string): string => {
    switch (outcome._tag) {
        case 'done': {
            return proposalText(outcome.summary, `${text(locale, 'done')}${staysOpen(locale, outcome.openIn)}`);
        }
        case 'failed': {
            return proposalText(outcome.summary, failureText(locale, outcome.failure).text);
        }
        case 'unheard': {
            return menuText(locale, 'requestUndelivered');
        }
        case 'rejected': {
            return text(locale, 'rejected');
        }
        case 'awaiting': {
            return proposalText(outcome.viewerSummary, asked);
        }
        case 'missing':
        case 'expired': {
            return text(locale, 'expired');
        }
        default: {
            return outcome satisfies never;
        }
    }
};
