import { expect, layer } from '@effect/vitest';
import { PollOptionsSchema, LocaleEnum } from '@rondo/contracts';
import { DbService, pendingAction, pollVote, telegramPoll, PendingActionStatusEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { DecisionService } from '../../src/action/service/decision.service.ts';
import { ProposalService } from '../../src/action/service/proposal.service.ts';
import { VoteService } from '../../src/signup/service/vote.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedGame } from '../../src/testing/util/seed-game.util.ts';

const cutoff = new Date('2100-01-01');

const answer = Effect.fn('test.answer')(function* (pollId: string, optionIds: readonly number[]) {
    const voteService = yield* VoteService;
    return yield* voteService.applyAnswer({ pollId, optionIds, user: { id: 8n, firstName: 'Player' } });
});

layer(CoreTestLayer, { timeout: 60_000 })('stored actions and ballots', it => {
    it.effect('keeps the original vote positions, unknown fallback and withdrawn vote distinct', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const { sessionId } = yield* seedGame('vote-order');
            const ballots = (id: string) => db.select({ choice: pollVote.choice }).from(pollVote).where(eq(pollVote.pollId, id));
            for (const [id, options] of [
                ['old', ['in', 'gk', 'out']],
                ['current', ['in', 'out']],
                ['future', ['in', 'unknown', 'out']]
            ] as const) {
                const decoded = yield* Schema.decodeEffect(PollOptionsSchema)(options);
                expect(decoded).toStrictEqual(options);
                yield* db.insert(telegramPoll).values({ pollId: id, sessionId, options: decoded, chatId: -8n, messageId: options.length });
                yield* answer(id, [1]);
                const recorded = yield* ballots(id);
                expect(recorded).toStrictEqual([{ choice: id === 'old' ? 'yes' : 'no' }]);
                yield* answer(id, []);
                const withdrawn = yield* ballots(id);
                expect(withdrawn).toStrictEqual([]);
            }
            const invalid = yield* Effect.isFailure(Schema.decodeUnknownEffect(PollOptionsSchema)([null]));
            expect(invalid).toBe(true);
        })
    );

    it.effect('refuses to silently drop an unknown field on a new proposal', () =>
        recordTelegram(function* () {
            const proposalService = yield* ProposalService;

            const db = yield* DbService;
            const { sessionId, communityId } = yield* seedGame('strict-action');
            const action = { _tag: 'close_poll', sessionId, unrecognized: true } as const;
            const result = yield* Effect.exit(proposalService.propose({ communityId, tgUserId: 7n, action, summary: 'close' }));
            expect(Exit.isFailure(result)).toBe(true);
            const rows = yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId));
            expect(rows).toStrictEqual([]);
        })
    );

    it.effect('never runs a decided closure, even when cleanup retains every required field', () =>
        recordTelegram(function* () {
            const proposalService = yield* ProposalService;
            const decisionService = yield* DecisionService;

            const db = yield* DbService;
            const { sessionId, communityId } = yield* seedGame('decided');
            const action = { _tag: 'close_poll', sessionId } as const;
            const actionId = yield* proposalService.propose({ communityId, tgUserId: 7n, action, summary: 'close' });
            yield* db.update(pendingAction).set({ status: PendingActionStatusEnum.REJECTED }).where(eq(pendingAction.id, actionId));
            yield* proposalService.removeTexts(cutoff);
            const [row] = yield* db.select().from(pendingAction).where(eq(pendingAction.id, actionId));
            expect(row?.payload).toStrictEqual(action);
            expect(row?.summary).toBe('');
            const outcome = yield* decisionService.decide({
                actionId,
                tgUserId: 7n,
                confirm: true,
                context: () =>
                    Effect.succeed({ communityId, timezone: 'UTC', actorPersonId: null, group: Option.none(), groupLocale: LocaleEnum.UK })
            });
            expect(outcome._tag).toBe('missing');
        })
    );
});
