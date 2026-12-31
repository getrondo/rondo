import { playedOutcomes } from '../constant/played-outcomes.constant.ts';

import { hasYes } from './has-yes.util.ts';

import type { PeriodStatisticsInterface } from '../interface/period-statistics.interface.ts';
import type { PersonGameInterface } from '../interface/person-game.interface.ts';
import type { PersonPollInterface } from '../interface/person-poll.interface.ts';

const countOf = <Item>(items: readonly Item[], isCounted: (item: Item) => boolean): number => items.filter(item => isCounted(item)).length;

export const summarize = (polls: readonly PersonPollInterface[], games: readonly PersonGameInterface[]): PeriodStatisticsInterface => {
    const participation = polls.filter(({ kind }) => kind === 'participation');
    const yes = participation.filter(({ choice }) => choice === 'yes');
    const named = games.filter(({ squad }) => squad === 'named');
    const withYes = games.filter(game => hasYes(game));

    return {
        polls: {
            unit: 'polls',
            answered: polls.length,
            participationYes: yes.length,
            participationYesTwoAnswers: countOf(yes, ({ answers }) => answers === 2),
            participationYesMoreAnswers: countOf(yes, ({ answers }) => answers !== 2),
            participationNo: countOf(participation, ({ choice }) => choice === 'no'),
            participationUnreadable: countOf(participation, ({ choice }) => choice === 'other'),
            reserveYes: countOf(polls, ({ kind, choice }) => kind === 'reserve' && choice === 'yes')
        },
        games: {
            unit: 'games',
            withYesVote: withYes.length,
            namedInSquad: named.length,
            yesAndInSquad: countOf(named, game => hasYes(game)),
            yesWithoutPostedSquad: countOf(withYes, ({ squad }) => squad === 'not_posted'),
            yesButNotInSquad: countOf(withYes, ({ squad }) => squad === 'not_named'),
            inSquadWithoutVote: countOf(named, ({ vote }) => vote === 'none'),
            inSquadDespiteNo: countOf(named, ({ vote }) => vote === 'no'),
            attendanceRecorded: countOf(games, ({ attendance }) => playedOutcomes.some(outcome => outcome === attendance))
        }
    };
};
