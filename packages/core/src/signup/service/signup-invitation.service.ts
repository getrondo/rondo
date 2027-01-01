import { isObject, isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import { SessionStatusEnum, SportEnum, type SessionIdType } from '@rondo/contracts';
import { DbService, SignupNoticeKindEnum as Kind, signupPreference as preference } from '@rondo/db';
import { inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { GroupSettingsService } from '../../community/service/group-settings.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { minimumOf } from '../../session/util/minimum-of.util.ts';
import { SignupNoticeRepository } from '../repository/signup-notice.repository.ts';

import { SeatService } from './seat.service.ts';
import { SignupPreferenceService } from './signup-preference.service.ts';

import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

type Roster = Effect.Success<ReturnType<SeatService['Service']['players']>>;
const shortage = (game: SessionViewInterface, roster: Roster) => {
    const minimum = minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned);
    return roster.signed.length < minimum && isEmptyArray(roster.waiting) ? minimum : null;
};

const windowMs = 3 * 60 * 60 * 1000;
const maxHelpers = 6;
const inWindow = (game: Pick<SessionViewInterface, 'status' | 'startsAt'>, now: Date) =>
    game.status === SessionStatusEnum.OPEN && game.startsAt > now && game.startsAt <= addMillis(now, windowMs);

export class SignupInvitationService extends Context.Service<SignupInvitationService>()('@rondo/core/SignupInvitationService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const preferences = yield* SignupPreferenceService;
        const seats = yield* SeatService;
        const sessions = yield* SessionService;
        const settings = yield* GroupSettingsService;

        const repo = yield* SignupNoticeRepository;
        const due = Effect.fn('SignupInvitationService.due')(function* (now: Date) {
            const games = yield* repo.due(now);
            return games.map(game => ({ id: game.id, prompt: game.prompt && inWindow(game, now) }));
        });
        const outcome = (wave: Effect.Success<ReturnType<typeof repo.wave>>) => {
            if (isEmptyArray(wave)) {
                return 'closed' as const;
            }
            if (wave.some(row => !row.refused && !isDefined(row.messageId))) {
                return 'pending' as const;
            }
            return wave.filter(item => isDefined(item.messageId)).length;
        };
        const sent = Effect.fn('SignupInvitationService.sent')(function* (id: SessionIdType) {
            const wave = yield* repo.wave(id);
            return outcome(wave);
        });

        const offerFor = Effect.fn('SignupInvitationService.offerFor')(function* (
            game: SessionViewInterface,
            now: Date,
            { adminId, roster }: { readonly adminId?: bigint; readonly roster?: Roster }
        ) {
            const { id: sessionId, communityId } = game;
            if (game.sport !== SportEnum.FOOTBALL || game.startsAt <= now) {
                return 'closed' as const;
            }
            const admin = yield* settings.approverOf(communityId);
            if (Option.isNone(admin) || (isDefined(adminId) && admin.value.tgUserId !== adminId)) {
                return 'closed' as const;
            }
            const wave = yield* repo.wave(sessionId);
            if (wave.some(row => !row.refused)) {
                return outcome(wave);
            }
            if (game.status === SessionStatusEnum.FULL) {
                return 'enough' as const;
            }
            if (!inWindow(game, now)) {
                return 'closed' as const;
            }
            const current = roster ?? (yield* seats.players(sessionId));
            const minimum = shortage(game, current);
            if (!isDefined(minimum)) {
                return 'enough' as const;
            }
            const poll = yield* repo.organizer(sessionId, communityId, admin.value.tgUserId);
            if (!isDefined(poll?.personId)) {
                return 'closed' as const;
            }
            const { personId } = poll;
            const order = yield* repo.helpers(sessionId, communityId);
            const filter = inArray(
                preference.id,
                order.map(row => row.id)
            );
            // Lock in id order across games. The least recently called get the first invitations.
            const pool = yield* preferences.recipients(filter, !isDefined(roster));
            const available = new Map(
                pool.filter(row => row.personId !== personId && !current.known.has(row.personId)).map(row => [row.preferenceId, row])
            );
            const helpers = order.flatMap(({ id }) => available.get(id) ?? []).slice(0, maxHelpers);
            return isNotEmptyArray(helpers)
                ? { game, pollId: poll.id, admin: admin.value, personId, minimum, taken: current.signed.length, helpers }
                : outcome(wave);
        });

        const candidates = Effect.fn('SignupInvitationService.candidates')(function* (
            game: SessionViewInterface,
            now: Date,
            options: { readonly adminId: bigint; readonly roster: Roster }
        ) {
            const offer = yield* offerFor(game, now, options);
            return isObject(offer) ? offer.helpers.length : 0;
        });

        const claim = Effect.fn('SignupInvitationService.claim')(function* (
            sessionId: SessionIdType,
            now: Date,
            approval?: { readonly tgUserId: bigint; readonly count: number }
        ) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const open = yield* seats.lockSession(sessionId);
                    if (Option.isNone(open)) {
                        return 'closed' as const;
                    }
                    const game = yield* sessions.get(sessionId);
                    if (Option.isNone(game)) {
                        return 'closed' as const;
                    }
                    const offer = yield* offerFor(game.value, now, isDefined(approval) ? { adminId: approval.tgUserId } : {});
                    if (!isObject(offer)) {
                        return offer;
                    }
                    const { admin, personId } = offer;
                    const origin = { sessionId, startsAt: offer.game.startsAt, pollId: offer.pollId };
                    const prompt = { ...origin, tgUserId: admin.tgUserId, personId, claimedAt: now, kind: Kind.PROMPT };
                    if (!isDefined(approval)) {
                        const [saved] = yield* repo.insert([prompt]);
                        return isDefined(saved) ? { ...offer, prompt } : ('closed' as const);
                    }
                    const helpers = offer.helpers.slice(0, approval.count);
                    const invitationsToSend = helpers.map(({ personId: id, tgUserId, preferenceId }) => ({
                        ...origin,
                        tgUserId,
                        personId: id,
                        preferenceId,
                        kind: Kind.HELPER
                    }));
                    yield* repo.insert(invitationsToSend);
                    return { ...offer, helpers, prompt };
                })
            );
        });

        return { due, claim, candidates, sent, shortage };
    })
}) {
    static readonly layer = Layer.effect(SignupInvitationService, SignupInvitationService.make);
}
