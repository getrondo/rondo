import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { leaderOf } from './leader-of.util.ts';
import { standingsOf } from './standings-of.util.ts';

import type { GameRecordInterface } from '../interface/game-record.interface.ts';
import type { RecordedGoalInterface } from '../interface/recorded-goal.interface.ts';
import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { WaitingInterface } from '../interface/waiting.interface.ts';
import type { EntryType } from '../type/entry.type.ts';
import type { PairType } from '../type/pair.type.ts';
import type { MatchIdType, EntryIdType, PersonIdType, EntryBodySchema } from '@rondo/contracts';

type TargetId = typeof EntryBodySchema.cases.remove.fields.targetId.Type;

// The wire format lets a removal name either a goal or a match
const targetOf = <Value>(rows: ReadonlyMap<TargetId, Value>, id: TargetId) => rows.get(id);

interface Said {
    readonly by: PersonIdType;
    readonly value: string;
    readonly body: typeof EntryBodySchema.Type;
}

interface Fold {
    readonly teams: readonly number[];
    readonly owned: Map<string, Said>;
    readonly removed: Set<TargetId>;
    // Late goals the players did not accept, so the score never had them
    readonly declined: Set<TargetId>;
    // Goals the board knew of a player when somebody said the total
    readonly liveThen: Map<PersonIdType, number>;
    readonly goals: Map<EntryIdType, Pick<RecordedGoalInterface, 'by' | 'side'> & { readonly matchId: MatchIdType }>;
    readonly matches: Map<MatchIdType, Pick<RecordedMatchInterface, 'by' | 'teams' | 'field'>>;
    waiting: (WaitingInterface & { readonly key: string; readonly value: string })[];
}

// What an entry says, and about what. Two people who say the same about the same thing agree
const claimOf = (body: typeof EntryBodySchema.Type): { readonly key: string; readonly value: string } | null => {
    switch (body.kind) {
        case 'winner': {
            return { key: 'winner', value: String(body.team) };
        }
        case 'total': {
            return { key: `total:${body.playerId}`, value: String(body.goals) };
        }
        case 'credit': {
            return { key: `credit:${body.goalId}`, value: JSON.stringify([body.scorerId, body.assistId]) };
        }
        case 'score': {
            return { key: `score:${body.matchId}`, value: JSON.stringify(body.goals) };
        }
        case 'reopen': {
            return { key: `score:${body.matchId}`, value: 'open' };
        }
        case 'leaves': {
            return { key: `leaves:${body.matchId}`, value: String(body.team) };
        }
        case 'remove': {
            return { key: `remove:${body.targetId}`, value: 'removed' };
        }
        case 'goal':
        case 'decline': {
            return null;
        }
        default: {
            return body satisfies never;
        }
    }
};

const scoreOf = (body: typeof EntryBodySchema.Type | undefined): PairType | null => (body?.kind === 'score' ? body.goals : null);

const matchesOf = (fold: Fold): RecordedMatchInterface[] =>
    [...fold.matches.entries()].flatMap(([id, match]) => {
        if (fold.removed.has(id)) {
            return [];
        }

        const goals = [...fold.goals.entries()].flatMap(([goalId, goal]): RecordedGoalInterface[] => {
            if (goal.matchId !== id || fold.removed.has(goalId)) {
                return [];
            }

            const credit = fold.owned.get(`credit:${goalId}`)?.body;
            const { scorerId, assistId } = credit?.kind === 'credit' ? credit : { scorerId: null, assistId: null };

            return [{ id: goalId, by: goal.by, side: goal.side, scorerId, assistId }];
        });
        const stored = scoreOf(fold.owned.get(`score:${id}`)?.body);

        // Every goal was taken back, so nobody played it yet
        if (!isDefined(stored) && !isNotEmptyArray(goals)) {
            return [];
        }

        const leaves = fold.owned.get(`leaves:${id}`)?.value;

        return [
            {
                ...match,
                id,
                goals,
                score: stored ?? [goals.filter(({ side }) => side === 0).length, goals.filter(({ side }) => side === 1).length],
                isFinal: isDefined(stored),
                leaves: isDefined(leaves) ? Number(leaves) : null
            }
        ];
    });

// Who did all of it. Nobody owns what several people made
const onlyOne = (people: readonly PersonIdType[]): PersonIdType | null => (new Set(people).size === 1 ? (people[0] ?? null) : null);

const liveGoalsOf = (matches: readonly RecordedMatchInterface[], playerId: PersonIdType): number =>
    matches.flatMap(({ goals }) => goals).filter(({ scorerId }) => scorerId === playerId).length;

// Whoever says a total has seen the goals of the board. A phone can deliver more of them later, and then the higher number counts
const totalOf = (fold: Fold, matches: readonly RecordedMatchInterface[], playerId: PersonIdType): number | null => {
    const said = fold.owned.get(`total:${playerId}`);
    const live = liveGoalsOf(matches, playerId);

    if (isDefined(said)) {
        return live > (fold.liveThen.get(playerId) ?? 0) ? Math.max(Number(said.value), live) : Number(said.value);
    }

    return live > 0 ? live : null;
};

// What counts now: said by a person, or worked out from the matches, which nobody owns
const currentOf = (
    fold: Fold,
    key: string,
    body: typeof EntryBodySchema.Type
): { readonly by: PersonIdType | null; readonly value: string } | null => {
    const said = fold.owned.get(key);

    if (body.kind === 'total') {
        const total = totalOf(fold, matchesOf(fold), body.playerId);

        return isDefined(total) ? { by: said?.value === String(total) ? said.by : null, value: String(total) } : null;
    }

    if (isDefined(said)) {
        return said;
    }

    if (body.kind === 'winner') {
        const leader = leaderOf(standingsOf(fold.teams, matchesOf(fold)));

        return isDefined(leader) ? { by: null, value: String(leader) } : null;
    }

    if (body.kind === 'score') {
        const match = matchesOf(fold).find(({ id }) => id === body.matchId);

        return isDefined(match) ? { by: onlyOne(match.goals.map(goal => goal.by)), value: JSON.stringify(match.score) } : null;
    }

    if (body.kind === 'remove') {
        const match = matchesOf(fold).find(({ id }) => id === body.targetId);
        const ended = fold.owned.get(`score:${body.targetId}`)?.by;
        const makers = isDefined(match) ? [match.by, ...match.goals.map(goal => goal.by), ...(isDefined(ended) ? [ended] : [])] : [];

        return { by: targetOf(fold.goals, body.targetId)?.by ?? onlyOne(makers), value: 'kept' };
    }

    return null;
};

const isAboutSomething = (fold: Fold, body: typeof EntryBodySchema.Type): boolean => {
    if (body.kind === 'credit') {
        return fold.goals.has(body.goalId) && !fold.removed.has(body.goalId);
    }

    if (body.kind === 'remove') {
        return (
            !fold.removed.has(body.targetId) &&
            (isDefined(targetOf(fold.goals, body.targetId)) || isDefined(targetOf(fold.matches, body.targetId)))
        );
    }

    return (body.kind !== 'leaves' && body.kind !== 'reopen') || fold.matches.has(body.matchId);
};

const settle = (fold: Fold, key: string, said: Said) => {
    // On parallel pitches, the waiting team goes to the first match to finish, regardless of who scored first
    if (said.body.kind === 'score' && !fold.owned.has(key)) {
        const { matchId } = said.body;
        const match = fold.matches.get(matchId);
        if (isDefined(match)) {
            fold.matches.delete(matchId);
            fold.matches.set(matchId, match);
        }
    }
    fold.owned.set(key, said);
    fold.waiting = fold.waiting.filter(entry => entry.key !== key);

    if (said.body.kind === 'total') {
        fold.liveThen.set(said.body.playerId, liveGoalsOf(matchesOf(fold), said.body.playerId));
    }

    // The goals are the score again, and whoever ends the match decides anew who leaves
    if (said.body.kind === 'reopen') {
        fold.owned.delete(key);
        fold.owned.delete(`leaves:${said.body.matchId}`);
    }

    if (said.body.kind === 'remove') {
        fold.removed.add(said.body.targetId);
    }
};

// The match ended before this goal arrived or was taken back, so the change asks for another score
const lateScoreOf = (fold: Fold, { id, by, isAdmin, body }: EntryType, goalId: TargetId): EntryType | null => {
    const goal = targetOf(fold.goals, goalId);
    if (!isDefined(goal)) {
        return null;
    }
    const { matchId, side } = goal;
    const key = `score:${matchId}`;
    const match = fold.matches.get(matchId);
    const ended = scoreOf(fold.owned.get(key)?.body);
    const seen = scoreOf(fold.waiting.find(waiting => waiting.key === key && waiting.by === by)?.body) ?? ended;

    if (!isDefined(match) || !isDefined(ended) || !isDefined(seen)) {
        return null;
    }

    const step = body.kind === 'remove' ? -1 : 1;
    const [left, right] = seen;
    const goals: PairType = side === 0 ? [Math.max(0, left + step), right] : [left, Math.max(0, right + step)];

    return { id, by, isAdmin, body: { kind: 'score', matchId, teams: match.teams, field: match.field, goals } };
};

// Everybody knows best what they said themselves and how many goals they scored
const mayDecide = (current: ReturnType<typeof currentOf>, { by, isAdmin, body }: EntryType): boolean =>
    !isDefined(current) || current.by === by || isAdmin || (body.kind === 'total' && body.playerId === by);

const read = (fold: Fold, entry: EntryType) => {
    const { id, by, body } = entry;

    if ((body.kind === 'goal' || body.kind === 'score') && !fold.matches.has(body.matchId)) {
        fold.matches.set(body.matchId, { by, teams: body.teams, field: body.field });
    }

    if (body.kind === 'goal') {
        fold.goals.set(id, { matchId: body.matchId, by, side: body.side });
        const late = lateScoreOf(fold, entry, id);

        if (isDefined(late)) {
            read(fold, late);
        }

        return;
    }

    if (body.kind === 'decline') {
        fold.declined.add(body.entryId);
        fold.waiting = fold.waiting.filter(({ entryId }) => entryId !== body.entryId);

        return;
    }

    const claim = claimOf(body);

    if (!isDefined(claim) || !isAboutSomething(fold, body)) {
        return;
    }

    const { key, value } = claim;
    const current = currentOf(fold, key, body);
    const others = fold.waiting.filter(waiting => waiting.key !== key || waiting.by !== by);
    const agreed = others.find(waiting => waiting.key === key && waiting.value === value);
    // Goals of several phones are a score, but the match ends only when somebody says so
    const isEnd = body.kind === 'score' && !fold.owned.has(key);
    const isSame = current?.value === value;

    if (isSame && !isEnd) {
        // What somebody asked for already counts, so nobody waits for it any more
        fold.waiting = others.filter(waiting => waiting.key !== key || waiting.value !== value);
    } else if (isSame || mayDecide(current, entry) || isDefined(agreed)) {
        settle(fold, key, { by: agreed?.by ?? by, value, body });

        const isCounted = body.kind === 'remove' && isDefined(targetOf(fold.goals, body.targetId)) && !fold.declined.has(body.targetId);
        const late = isCounted ? lateScoreOf(fold, entry, body.targetId) : null;

        if (isDefined(late)) {
            read(fold, late);
        }
    } else {
        fold.waiting = [...others, { key, value, entryId: id, by, body }];
    }
};

const isStillOpen = (fold: Fold, { body }: WaitingInterface): boolean =>
    isAboutSomething(fold, body) && !('matchId' in body && fold.removed.has(body.matchId));

export const foldRecord = (entries: readonly EntryType[], teams: readonly number[]): GameRecordInterface => {
    const fold: Fold = {
        teams,
        owned: new Map(),
        removed: new Set(),
        declined: new Set(),
        liveThen: new Map(),
        goals: new Map(),
        matches: new Map(),
        waiting: []
    };
    const seen = new Set<EntryIdType>();

    for (const entry of entries) {
        if (!seen.has(entry.id)) {
            seen.add(entry.id);
            read(fold, entry);
        }
    }

    const matches = matchesOf(fold);
    const said = [...fold.owned.values()].flatMap(({ body }) => (body.kind === 'total' ? [body.playerId] : []));
    const scorers = matches.flatMap(({ goals }) => goals.flatMap(({ scorerId }) => (isDefined(scorerId) ? [scorerId] : [])));
    const totals = new Map([...said, ...scorers].map(playerId => [playerId, totalOf(fold, matches, playerId) ?? 0]));
    const winner = fold.owned.get('winner')?.value;

    return {
        winner: isDefined(winner) ? Number(winner) : leaderOf(standingsOf(teams, matches)),
        totals,
        matches,
        waiting: fold.waiting.filter(entry => isStillOpen(fold, entry)).map(({ entryId, by, body }) => ({ entryId, by, body }))
    };
};
