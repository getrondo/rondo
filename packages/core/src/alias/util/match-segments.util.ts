import { isDefined } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { minGames } from '../constant/min-games.constant.ts';

import { cumulative } from './cumulative.util.ts';
import { hasVoted } from './has-voted.util.ts';
import { makeCache } from './make-cache.util.ts';
import { scoreOf } from './score-of.util.ts';
import { splitByGaps } from './split-by-gaps.util.ts';

import type { AliasGameInterface } from '../interface/alias-game.interface.ts';
import type { SquadInterface } from '../interface/squad.interface.ts';
import type { VoteMatchInterface } from '../interface/vote-match.interface.ts';
import type { VoteRangeInterface } from '../interface/vote-range.interface.ts';
import type { indexVotes } from './index-votes.util.ts';
import type { AliasIdType, PersonIdType } from '@rondo/contracts';

const minShare = 0.9;

const minMargin = 0.12;

const runCost = 1;

const between = (totals: readonly number[], { start, end }: VoteRangeInterface): number => (totals[end] ?? 0) - (totals[start] ?? 0);

const personsIn = (games: readonly SquadInterface[]): Set<PersonIdType> => new Set(games.flatMap(({ yes }) => [...(yes ?? [])]));

type VoteIndex = ReturnType<typeof indexVotes>;

const judgeTimeline = (index: VoteIndex, aliasId: AliasIdType, timeline: readonly AliasGameInterface[]) => {
    const judgedGames = cumulative(timeline.map(({ yes }) => isDefined(yes)));
    const voters = [...personsIn(timeline)].map(personId => ({
        personId,
        voted: hasVoted(timeline, personId),
        yes: index.yesOf(personId)
    }));
    const otherGames = makeCache((personId: PersonIdType) => index.evidence.gamesUnderOtherName(personId, aliasId));

    return (range: VoteRangeInterface): Option.Option<VoteMatchInterface> => {
        const segment = timeline.slice(range.start, range.end);
        const window = index.windowOf(segment);
        const games = between(judgedGames, range);
        const ranked = voters
            .map(({ personId, voted, yes }) => ({ personId, shared: between(voted, range), yes: between(yes, window) }))
            .filter(({ shared }) => shared > 0)
            .map(({ personId, shared, yes }) => ({ personId, shared, yes, score: scoreOf(shared, games, yes) }))
            .toSorted((left, right) => right.score - left.score);
        const [best, runnerUp] = ranked;

        if (!isDefined(best)) {
            return Option.none();
        }

        const rivalScore = index
            .rivalsOf(best.personId)
            .filter(rival => rival.aliasId !== aliasId)
            .reduce((top, rival) => Math.max(top, scoreOf(between(rival.shared, window), between(rival.presence, window), best.yes)), 0);
        const others = otherGames(best.personId);

        return Option.some({
            aliasId,
            personId: best.personId,
            sessionIds: segment.map(({ sessionId }) => sessionId),
            games,
            shared: best.shared,
            score: best.score,
            margin: best.score - Math.max(rivalScore, runnerUp?.score ?? 0),
            mutual: best.score > rivalScore,
            conflict: segment.some(({ sessionId }) => others.has(sessionId))
        });
    };
};

const isCertain = ({ games, shared, margin, mutual, conflict }: VoteMatchInterface): boolean =>
    games >= minGames && shared / games >= minShare && mutual && margin >= minMargin && !conflict;

interface Run {
    readonly range: VoteRangeInterface;
    readonly match: VoteMatchInterface | null;
}

interface Partition {
    readonly value: number;
    readonly runs: readonly Run[];
}

const extended = (before: Partition, range: VoteRangeInterface, match: VoteMatchInterface | null): Partition => ({
    value: before.value + (match?.shared ?? 0) - runCost,
    runs: [...before.runs, { range, match }]
});

const bestPartition = (length: number, certain: (range: VoteRangeInterface) => VoteMatchInterface | null): readonly Run[] => {
    const partitions: Partition[] = [{ value: 0, runs: [] }];

    for (let end = 1; end <= length; end += 1) {
        const options = partitions.flatMap((before, start) => {
            const match = end - start >= minGames ? certain({ start, end }) : null;
            const last = before.runs.at(-1);
            const isAfterGap = isDefined(last) && !isDefined(last.match);

            return isDefined(match) || !isAfterGap ? [extended(before, { start, end }, match)] : [];
        });
        const [best] = options.toSorted((left, right) => right.value - left.value);
        partitions.push(best ?? { value: 0, runs: [] });
    }

    return partitions[length]?.runs ?? [];
};

const withoutUnexplainedEdges = (timeline: readonly AliasGameInterface[], runs: readonly Run[]): VoteMatchInterface[] =>
    runs.flatMap(({ range, match }, position) => {
        if (!isDefined(match)) {
            return [];
        }

        const games = timeline.slice(range.start, range.end);
        const explained = games.map(({ yes }) => yes?.has(match.personId) === true);
        const first = position === 0 ? 0 : explained.indexOf(true);
        const last = position === runs.length - 1 ? games.length : explained.lastIndexOf(true) + 1;

        return [{ ...match, sessionIds: games.slice(first, last).map(({ sessionId }) => sessionId) }];
    });

export const matchSegments = (
    index: VoteIndex,
    aliasId: AliasIdType
): { readonly segments: number; readonly matches: VoteMatchInterface[] } => {
    const results = splitByGaps(index.evidence.timelines.get(aliasId) ?? []).map(period => {
        const judgeRange = judgeTimeline(index, aliasId, period);
        const certain = (range: VoteRangeInterface): VoteMatchInterface | null =>
            judgeRange(range).pipe(
                Option.filter(match => isCertain(match)),
                Option.getOrNull
            );
        const whole = certain({ start: 0, end: period.length });
        const runs = bestPartition(period.length, certain);
        const persons = new Set(runs.flatMap(({ match }) => (isDefined(match) ? [match.personId] : [])));

        if (persons.size > 1) {
            return { segments: runs.length, matches: withoutUnexplainedEdges(period, runs) };
        }

        return { segments: 1, matches: isDefined(whole) ? [whole] : [] };
    });

    return {
        segments: results.reduce((total, { segments }) => total + segments, 0),
        matches: results.flatMap(({ matches }) => matches)
    };
};
