import { randomUUID } from 'node:crypto';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { EntryIdSchema, MatchIdSchema, PersonIdSchema, type EntryIdType, type EntryBodySchema } from '@rondo/contracts';
import { type GameViewInterface, type GameRecordService, winnerOf } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { agreeCard } from '../screen/agree-card.screen.ts';
import { goalsCard } from '../screen/goals-card.screen.ts';
import { pairsCard } from '../screen/pairs-card.screen.ts';
import { playersCard } from '../screen/players-card.screen.ts';
import { removeCard } from '../screen/remove-card.screen.ts';
import { resultCard } from '../screen/result-card.screen.ts';
import { scoreCard } from '../screen/score-card.screen.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { AnswerInterface } from '../interface/answer.interface.ts';
import type { CardUserInterface } from '../interface/card-user.interface.ts';
import type { PairType } from '@rondo/board';

const pairOf = (raw: string | undefined): PairType | null => {
    const [left, right] = (raw ?? '').split('-').map(Number);

    return isDefined(left) && isDefined(right) && Number.isInteger(left) && Number.isInteger(right) ? [left, right] : null;
};

interface TapInterface {
    readonly view: GameViewInterface;
    readonly user: CardUserInterface;
    readonly args: readonly string[];
    readonly id: EntryIdType;
    readonly add: (body: typeof EntryBodySchema.Type) => ReturnType<GameRecordService['Service']['addEntries']>;
}

const saidNow = Effect.fn('Bot.saidNow')(function* ({ id, add, user }: TapInterface, body: typeof EntryBodySchema.Type) {
    const view = yield* add(body);
    const isAsked = view.record.waiting.some(({ entryId }) => entryId === id);

    return { view, toast: recordText(user.locale, isAsked ? 'asked' : 'saved') };
});

const chooseWinner = Effect.fn('Bot.chooseWinner')(function* (tap: TapInterface) {
    const { view, user, args } = tap;
    const team = Number(args[0]);

    if (isDefined(view.official)) {
        return { toast: recordText(user.locale, 'officialKept') };
    }

    // The points already say it, or somebody did
    if (winnerOf(view) === team && !isNotEmptyArray(view.record.waiting)) {
        return { toast: recordText(user.locale, 'saved') };
    }

    const { toast } = yield* saidNow(tap, { kind: 'winner', team });

    return { toast };
});

const chooseGoals = Effect.fn('Bot.chooseGoals')(function* (tap: TapInterface) {
    const { user, args } = tap;
    const playerId = isDefined(args[1]) ? fromShortId(args[1], PersonIdSchema) : user.personId;

    if (!isDefined(playerId)) {
        return { toast: menuText(user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'total', playerId, goals: Number(args[0]) });

    return { toast, screen: goalsCard(view, user, { playerId }) };
});

const saveMatch = Effect.fn('Bot.saveMatch')(function* (tap: TapInterface) {
    const { user, args } = tap;
    const teams = pairOf(args[0]);
    const matchId = fromShortId(args[3] ?? '', MatchIdSchema);
    const goals: PairType = [Number(args[1]), Number(args[2])];

    if (!isDefined(teams) || !isDefined(matchId)) {
        return { toast: menuText(user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'score', matchId, teams, goals, field: 1 });
    const note = recordText(user.locale, 'added', { match: scoreLabel(view, { teams, score: goals }) });

    return { toast, screen: pairsCard(view, user, { matchId: MatchIdSchema.make(randomUUID()), addedId: matchId, note }) };
});

const removeMatch = Effect.fn('Bot.removeMatch')(function* (tap: TapInterface) {
    const targetId = fromShortId(tap.args[0] ?? '', MatchIdSchema);

    if (!isDefined(targetId)) {
        return { toast: menuText(tap.user.locale, 'stale') };
    }

    const match = tap.view.record.matches.find(({ id }) => id === targetId);
    const { view, toast } = yield* saidNow(tap, { kind: 'remove', targetId });
    const isGone = isDefined(match) && !view.record.matches.some(({ id }) => id === targetId);
    const note = isGone ? recordText(tap.user.locale, 'removed', { match: scoreLabel(view, match) }) : '';

    return { toast, screen: pairsCard(view, tap.user, { matchId: MatchIdSchema.make(randomUUID()), note }) };
});

const agree = Effect.fn('Bot.agree')(function* (tap: TapInterface) {
    const entryId = fromShortId(tap.args[0] ?? '', EntryIdSchema);
    const waiting = tap.view.record.waiting.find(entry => entry.entryId === entryId);

    if (!isDefined(waiting)) {
        return { toast: recordText(tap.user.locale, 'nothingWaits'), screen: agreeCard(tap.view, tap.user) };
    }

    const { view, toast } = yield* saidNow(tap, waiting.body);

    return { toast, screen: agreeCard(view, tap.user) };
});

const decline = Effect.fn('Bot.decline')(function* (tap: TapInterface) {
    const entryId = fromShortId(tap.args[0] ?? '', EntryIdSchema);

    if (!isDefined(entryId)) {
        return { toast: menuText(tap.user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'decline', entryId });

    return { toast, screen: agreeCard(view, tap.user) };
});

const scoreStep = ({ view, user, args }: TapInterface, isSecond: boolean): AnswerInterface => {
    const teams = pairOf(args[0]);
    const matchId = fromShortId(args[isSecond ? 2 : 1] ?? '', MatchIdSchema);

    return isDefined(teams) && isDefined(matchId)
        ? { screen: scoreCard(view, user, { teams, first: isSecond ? Number(args[1]) : null, matchId }) }
        : { toast: menuText(user.locale, 'stale') };
};

const mostListed = 3;

const resultStep = (tap: TapInterface): AnswerInterface => {
    const teams = pairOf(tap.args[0]);
    const matchId = fromShortId(tap.args[1] ?? '', MatchIdSchema);
    const { goalLimit } = tap.view.rules;

    return isDefined(teams) && isDefined(matchId) && isDefined(goalLimit) && goalLimit <= mostListed
        ? { screen: resultCard(tap.view, tap.user, { teams, matchId, limit: goalLimit }) }
        : scoreStep(tap, false);
};

const show = (screen: ScreenInterface) => Effect.succeed<AnswerInterface>({ screen });

export const answerTo = (op: string, tap: TapInterface) => {
    const { view, user, args } = tap;

    switch (op) {
        case 'w': {
            return chooseWinner(tap);
        }
        case 'g': {
            return show(goalsCard(view, user, { playerId: user.personId }));
        }
        case 'n': {
            return chooseGoals(tap);
        }
        case 'm': {
            return show(
                goalsCard(view, user, { playerId: fromShortId(args[1] ?? '', PersonIdSchema) ?? user.personId, isMany: args[0] === '1' })
            );
        }
        case 'p': {
            return show(playersCard(view, user, Number(args[0] ?? 0) || 0));
        }
        case 'q': {
            return show(goalsCard(view, user, { playerId: fromShortId(args[0] ?? '', PersonIdSchema) ?? user.personId }));
        }
        case 'a': {
            return show(pairsCard(view, user, { matchId: MatchIdSchema.make(randomUUID()) }));
        }
        case 'b': {
            return Effect.succeed(resultStep(tap));
        }
        case 'f': {
            return Effect.succeed(scoreStep(tap, false));
        }
        case 'c': {
            return Effect.succeed(scoreStep(tap, true));
        }
        case 's': {
            return saveMatch(tap);
        }
        case 'd': {
            return show(removeCard(view, user));
        }
        case 'e': {
            return removeMatch(tap);
        }
        case 'o': {
            return show(agreeCard(view, user));
        }
        case 'y': {
            return agree(tap);
        }
        case 'z': {
            return decline(tap);
        }
        default: {
            return Effect.succeed<AnswerInterface>({ screen: 'close' });
        }
    }
};
