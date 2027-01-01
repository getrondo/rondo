import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { tableDecides } from '@rondo/board';
import { EntryIdSchema, PersonIdSchema } from '@rondo/contracts';
import { winnerOf } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { agreeCard } from '../screen/agree-card.screen.ts';
import { goalsCard } from '../screen/goals-card.screen.ts';
import { playersCard } from '../screen/players-card.screen.ts';
import { removeCard } from '../screen/remove-card.screen.ts';
import { matchOperation } from '../util/match-operation.util.ts';
import { recordText } from '../util/record-text.util.ts';

import { matchAnswer } from './match-answer.handler.ts';
import { saidNow } from './said-now.handler.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { AnswerInterface } from '../interface/answer.interface.ts';
import type { RecordTapInterface } from '../interface/record-tap.interface.ts';

const chooseWinner = Effect.fn('Bot.chooseWinner')(function* (tap: RecordTapInterface) {
    const { view, user, args } = tap;
    const team = Number(args[0]);

    if (isDefined(view.official)) {
        return { toast: recordText(user.locale, 'officialKept') };
    }

    // The points already say it, or somebody did
    if (winnerOf(view) === team && !isNotEmptyArray(view.record.waiting)) {
        return { toast: recordText(user.locale, 'saved') };
    }

    const { toast } = yield* saidNow(tap, { kind: 'winner', team }, current => !tableDecides(current.standings));

    return { toast };
});

const chooseGoals = Effect.fn('Bot.chooseGoals')(function* (tap: RecordTapInterface) {
    const { user, args } = tap;
    const playerId = isDefined(args[1]) ? fromShortId(args[1], PersonIdSchema) : user.personId;

    if (!isDefined(playerId)) {
        return { toast: menuText(user.locale, 'stale') };
    }

    const { view, toast } = yield* saidNow(tap, { kind: 'total', playerId, goals: Number(args[0]) });

    return { toast, screen: playerId === user.personId ? ('close' as const) : goalsCard(view, user, { playerId }) };
});

const review = Effect.fn('Bot.review')(function* (tap: RecordTapInterface, accept: boolean) {
    const { user } = tap;
    const entryId = fromShortId(tap.args[0] ?? '', EntryIdSchema);
    const waiting = tap.view.record.waiting.find(entry => entry.entryId === entryId);
    if (!isDefined(waiting)) {
        const screen = isNotEmptyArray(tap.view.record.waiting) ? agreeCard(tap.view, user) : ('close' as const);
        return { screen, toast: recordText(user.locale, 'nothingWaits') };
    }

    const { body } = waiting;
    const { view, toast, accepted } = yield* saidNow(tap, accept ? body : { kind: 'decline', entryId: waiting.entryId }, current =>
        current.record.waiting.some(entry => entry.entryId === waiting.entryId)
    );
    const screen = isNotEmptyArray(view.record.waiting) ? agreeCard(view, user) : ('close' as const);
    if (accepted && body.kind === 'remove') {
        const number = tap.view.record.matches.findIndex(match => match.id === body.targetId) + 1;
        const kept = view.record.matches.some(match => match.id === body.targetId);
        if (number > 0 && !view.record.waiting.some(change => change.entryId === waiting.entryId)) {
            return { screen, toast: recordText(user.locale, kept ? 'keptMatch' : 'removedMatch', { number }) };
        }
    }

    return { screen, toast };
});

const show = (screen: ScreenInterface) => Effect.succeed<AnswerInterface>({ screen });

export const answerTo = (op: string, tap: RecordTapInterface) => {
    const { view, user, args } = tap;

    const match = matchOperation(op);
    if (isDefined(match)) {
        return matchAnswer(match, tap);
    }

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
                goalsCard(view, user, { playerId: fromShortId(args[1] ?? '', PersonIdSchema) ?? user.personId, isMore: args[0] === '1' })
            );
        }
        case 'p': {
            return show(playersCard(view, user, Number(args[0] ?? 0) || 0));
        }
        case 'q': {
            return show(goalsCard(view, user, { playerId: fromShortId(args[0] ?? '', PersonIdSchema) ?? user.personId }));
        }
        case 'd': {
            return show(removeCard(view, user));
        }
        case 'o': {
            return show(agreeCard(view, user));
        }
        case 'y': {
            return review(tap, true);
        }
        case 'z': {
            return review(tap, false);
        }
        default: {
            return Effect.succeed<AnswerInterface>({ screen: 'close' });
        }
    }
};
