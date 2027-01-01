import { countOf } from '../../@generic/util/count-of.util.ts';
import { text } from '../../@generic/util/text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';

export const signupCounts = (locale: LocaleEnum, votes: number, others: number) => {
    const yes = countOf(locale, 'vote', votes);
    const voted = `${yes} ${text(locale, 'inPoll')}`;
    return [...(votes > 0 ? [voted] : []), `${others} ${text(locale, 'withoutVote')}`].join(' + ');
};
