import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { gamePayment } from '@rondo/db/schema/finance.schema';
import { membership } from '@rondo/db/schema/org.schema';
import { lineupEntry, teamMember } from '@rondo/db/schema/play.schema';
import { session, signup } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { and, eq, gte, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { communityProfile } from '../community/community.repository';
import { todayIn } from '../sessions/local-time';
import { listSessions } from '../sessions/session.service';
import { personNames } from '../teams/team-inputs';
import { addDays } from '../utils/add-days.util';

import { expectedPayersOf } from './expected-payers';
import { paymentsOf } from './game-payment';
import { paymentsEnabled } from './payee';
import { pricesOf } from './price-of';

import type { SessionView } from '../sessions/session.model';
import type { Board, BoardRow, ExpectedPayer, GamePrices, PayableGame, PaymentRow } from './payment.model';

export const paymentWindowDays = { back: 14, ahead: 7 } as const;
const skippedStatuses = new Set(['cancelled', 'moved', 'draft']);

const dueOf = (payer: ExpectedPayer, prices: GamePrices): number | null => {
    if (payer.role === 'gk') {
        return prices.gk;
    }

    return payer.isGuest ? prices.guest : prices.field;
};

export const boardOf = Effect.fn('Core.boardOf')(function* (sessionId: string) {
    const payers = yield* expectedPayersOf(sessionId);
    const payments = yield* paymentsOf(sessionId);
    const prices = yield* pricesOf(sessionId, payers.filter(payer => payer.role === 'field' && !payer.isGuest).length);
    const unexpected = payments.filter(payment => !payers.some(payer => payer.personId === payment.personId));
    const names = yield* personNames(unexpected.map(payment => payment.personId));
    const paymentOf = (personId: string): PaymentRow | null => payments.find(payment => payment.personId === personId) ?? null;
    const expectedRows: readonly BoardRow[] = payers.map(payer => ({
        payer,
        isExpected: true,
        dueCents: dueOf(payer, prices),
        payment: paymentOf(payer.personId)
    }));
    const extraRows: readonly BoardRow[] = unexpected.map(payment => ({
        payer: { personId: payment.personId, displayName: names.get(payment.personId) ?? '', role: 'field', isGuest: false, hostId: null },
        isExpected: false,
        dueCents: prices.field,
        payment
    }));
    const rows = [...expectedRows, ...extraRows];
    const sum = (selected: readonly BoardRow[], amount: (row: BoardRow) => number) =>
        selected.reduce((total, row) => total + amount(row), 0);

    return {
        prices,
        rows,
        totals: {
            expected: sum(expectedRows, row => row.dueCents ?? 0),
            claimed: sum(
                rows.filter(row => row.payment?.status === 'claimed'),
                row => row.payment?.amountCents ?? row.dueCents ?? 0
            ),
            confirmed: sum(
                rows.filter(row => row.payment?.status === 'confirmed'),
                row => row.payment?.amountCents ?? row.dueCents ?? 0
            )
        }
    } satisfies Board;
});

export const isPayableGame = (game: SessionView): boolean => !skippedStatuses.has(game.status);

const communitiesOf = Effect.fn('Core.paymentCommunities')(function* (personId: string, now: Date) {
    const db = yield* Db;
    const members = yield* db
        .select({ communityId: membership.communityId })
        .from(membership)
        .where(and(eq(membership.personId, personId), eq(membership.status, 'active')));
    const since = addDays(todayIn('UTC', now), -(paymentWindowDays.back + 1));
    const played = yield* db
        .select({ communityId: session.communityId })
        .from(signup)
        .innerJoin(session, eq(session.id, signup.sessionId))
        .where(and(eq(signup.personId, personId), gte(session.localDate, since)));

    return [...new Set([...members, ...played].map(row => row.communityId))];
});

// One query per table instead of a board per game: only games the person can be on are worth a board
const gamesWithPerson = Effect.fn('Core.gamesWithPerson')(function* (personId: string, sessionIds: readonly string[]) {
    const db = yield* Db;

    if (!isNotEmptyArray(sessionIds)) {
        return new Set<string>();
    }

    const ids = [...sessionIds];
    const signed = yield* db
        .select({ sessionId: signup.sessionId })
        .from(signup)
        .where(and(eq(signup.personId, personId), inArray(signup.sessionId, ids)));
    const posted = yield* db
        .select({ sessionId: teamMember.sessionId })
        .from(teamMember)
        .where(and(eq(teamMember.personId, personId), inArray(teamMember.sessionId, ids)));
    const imported = yield* db
        .select({ sessionId: lineupEntry.sessionId })
        .from(lineupEntry)
        .where(and(eq(lineupEntry.personId, personId), inArray(lineupEntry.sessionId, ids)));
    const paid = yield* db
        .select({ sessionId: gamePayment.sessionId })
        .from(gamePayment)
        .where(and(eq(gamePayment.personId, personId), inArray(gamePayment.sessionId, ids)));

    return new Set([...signed, ...posted, ...imported, ...paid].map(row => row.sessionId));
});

export const payableGamesOf = Effect.fn('Core.payableGamesOf')(function* (personId: string, now: Date) {
    const found: PayableGame[] = [];

    for (const communityId of yield* communitiesOf(personId, now)) {
        const profile = yield* communityProfile(communityId);

        if (Option.isNone(profile) || !(yield* paymentsEnabled(communityId))) {
            continue;
        }

        const today = todayIn(profile.value.timezone, now);
        const sessions = yield* listSessions(communityId, {
            from: addDays(today, -paymentWindowDays.back),
            to: addDays(today, paymentWindowDays.ahead)
        });

        const payable = sessions.filter(candidate => isPayableGame(candidate));
        const mine = yield* gamesWithPerson(
            personId,
            payable.map(candidate => candidate.id)
        );

        for (const game of payable.filter(candidate => mine.has(candidate.id))) {
            const row = (yield* boardOf(game.id)).rows.find(candidate => candidate.payer.personId === personId);

            if (isDefined(row)) {
                found.push({ game, row });
            }
        }
    }

    const isSettled = (entry: PayableGame): number => Number(entry.row.payment?.status === 'confirmed');

    return found.toSorted((left, right) => isSettled(left) - isSettled(right) || left.game.localDate.localeCompare(right.game.localDate));
});
