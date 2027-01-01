import { isDefined } from '@rnw-community/shared';

import { addDays } from '../../@generic/util/add-days.util.ts';
import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';
import { instantOf } from '../../session/util/instant-of.util.ts';
import { patternDays } from '../constant/pattern-days.constant.ts';

import { nextOn } from './next-on.util.ts';
import { predictGames } from './predict-games.util.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

interface PolledGame extends PastGameInterface {
    readonly lead: number;
}

const hour = 3_600_000;
const grace = 3 * hour;

// Take the last six distinct dates of a usual weekday, time and venue in 84 days. Require at least three
// first polls with a lead range ≤ 6h. Use the median elapsed lead, including imports and clock changes.
// Catch up for at most three hours, leaving at least twelve hours before kickoff
const timing = (games: readonly PolledGame[]) => {
    const sample = [...new Map(games.map(game => [game.localDate, game])).values()]
        .toSorted((left, right) => right.localDate.localeCompare(left.localDate))
        .slice(0, 6);
    const leads = sample.map(game => game.lead).toSorted((left, right) => left - right);
    const lower = leads[Math.floor((leads.length - 1) / 2)];
    const upper = leads[Math.floor(leads.length / 2)];
    if (leads.length < 3 || !isDefined(lower) || !isDefined(upper) || Math.max(...leads) - Math.min(...leads) > 6 * hour) {
        return null;
    }
    return (lower + upper) / 2;
};

export const dueGames = (history: readonly PolledGame[], now: Date, timezone: string) => {
    const today = instantToLocalDate(now, timezone);
    const candidates = predictGames(history, [], { today, limit: 7 });
    return candidates.flatMap(candidate => {
        if (candidate._tag !== 'new') {
            return [];
        }
        const weekday = weekdayOf(candidate.localDate);
        const slot = history.filter(
            game =>
                game.venueId === candidate.venueId &&
                game.localTime === candidate.localTime &&
                weekdayOf(game.localDate) === weekday &&
                game.localDate >= addDays(today, -patternDays)
        );
        const lead = timing(slot);
        if (!isDefined(lead)) {
            return [];
        }
        const earliest = addMillis(now, lead - grace);
        const localDate = nextOn(weekday, instantToLocalDate(earliest, timezone));
        const startsAt = instantOf(localDate, candidate.localTime, timezone);
        const remaining = startsAt.getTime() - now.getTime();
        return remaining >= 12 * hour && startsAt >= earliest && remaining <= lead
            ? [{ ...candidate, localDate, startsAt, dueAt: addMillis(startsAt, -lead) }]
            : [];
    });
};
