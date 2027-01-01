import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, resolveLocale, SessionStatusEnum, SportEnum, SignupStatusEnum } from '@rondo/contracts';
import { DbService, signupPreference, type signupNotice, SignupNoticeKindEnum } from '@rondo/db';
import { and, eq, lte, inArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { weekdayOf } from '../../@generic/util/weekday-of.util.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { markRosterChanged } from '../../team/util/mark-roster-changed.util.ts';
import { SignupNoticeRepository } from '../repository/signup-notice.repository.ts';

import { SeatService } from './seat.service.ts';
import { SignupInvitationService } from './signup-invitation.service.ts';
import { SignupPreferenceService } from './signup-preference.service.ts';
import { VoteService } from './vote.service.ts';

import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

type Notice = typeof signupNotice.$inferSelect;
type Receipt = Pick<Notice, 'sessionId' | 'tgUserId' | 'kind'>;
type Claim = Pick<Notice, 'sessionId' | 'personId' | 'kind'>;

const acceptsSignups = (game: SessionViewInterface, now: Date) =>
    game.startsAt > now && (game.status === SessionStatusEnum.OPEN || game.status === SessionStatusEnum.FULL);

export class SignupNoticeService extends Context.Service<SignupNoticeService>()('@rondo/core/SignupNoticeService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const preferences = yield* SignupPreferenceService;
        const sessions = yield* SessionService;
        const seats = yield* SeatService;
        const votes = yield* VoteService;
        const repo = yield* SignupNoticeRepository;
        const invitations = yield* SignupInvitationService;

        const pauses = Effect.fn('SignupNoticeService.pauses')(function* (now: Date, limit: number) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const matches = yield* repo.pauses(now, limit);
                    const filter = inArray(
                        signupPreference.id,
                        matches.map(row => row.id)
                    );
                    const recipients = yield* preferences.recipients(filter);
                    const removed = yield* db.delete(signupPreference).where(filter).returning({ id: signupPreference.id });
                    const details = new Map(matches.map(row => [row.id, row]));
                    const claimed = new Set(removed.map(row => row.id));
                    return recipients.flatMap(row => {
                        const info = details.get(row.preferenceId);
                        return isDefined(info) && claimed.has(info.id) ? [{ ...row, ...info }] : [];
                    });
                })
            );
        });

        // Both callers hold the session lock. Lock preferences in the same order across simultaneous games
        const seatWeekly = Effect.fn('SignupNoticeService.seatWeekly')(function* (game: SessionViewInterface) {
            if (game.sport !== SportEnum.FOOTBALL) {
                return false;
            }
            const { id: sessionId, communityId, localDate, startsAt } = game;
            const polls = yield* repo.polls(sessionId);
            const [poll] = polls;
            if (polls.length !== 1 || !isDefined(poll) || isDefined(poll.closedAt)) {
                return false;
            }
            const eligible = yield* preferences.recipients(
                and(
                    eq(signupPreference.communityId, communityId),
                    eq(signupPreference.weekday, weekdayOf(localDate)),
                    lte(signupPreference.enabledAt, poll.createdAt)
                )
            );
            if (!isNotEmptyArray(eligible)) {
                return false;
            }
            const kind = SignupNoticeKindEnum.WEEKLY;
            const previous = yield* repo.covered(communityId, localDate);
            const covered = new Set(previous.map(row => row.id));
            const roster = yield* seats.players(sessionId);
            // A published squad can override an older no. Keep other explicit answers for pause history.
            const squad = new Set([...roster.signed, ...roster.keepers].filter(row => !('status' in row)).map(row => row.personId));
            const players = eligible.filter(({ personId }) => !covered.has(personId) && !squad.has(personId));
            if (!isNotEmptyArray(players)) {
                return false;
            }
            const candidates = players.map(row => row.personId).filter(id => !roster.known.has(id));
            const versions = yield* seats.seatFree(game, roster, candidates);
            yield* repo.insert(
                players.map(({ personId, tgUserId, preferenceId }) => ({
                    personId,
                    tgUserId,
                    preferenceId,
                    kind,
                    sessionId,
                    startsAt,
                    pollId: poll.pollId,
                    automaticVersion: versions.get(personId) ?? null
                }))
            );
            return versions.size > 0;
        });

        const markWeekly = (sessionId: SessionIdType, now: Date) => markRosterChanged(db, sessionId, now);

        const catchUp = Effect.fn('SignupNoticeService.catchUp')(function* (id: SessionIdType, now: Date) {
            const changed = yield* db.transaction(() =>
                Effect.gen(function* () {
                    const open = yield* seats.lockSession(id);
                    const game = yield* sessions.get(id);
                    return Option.isSome(open) && Option.isSome(game) && game.value.startsAt > now && (yield* seatWeekly(game.value));
                })
            );
            if (changed) {
                yield* markWeekly(id, now);
            }
        });

        const prepare = Effect.fn('SignupNoticeService.prepare')(function* (claim: Claim, now: Date) {
            const open = yield* seats.lockSession(claim.sessionId);
            const target = yield* sessions.get(claim.sessionId);
            if (Option.isNone(open) || Option.isNone(target) || !acceptsSignups(target.value, now)) {
                return null;
            }
            const game = target.value;
            const helper = claim.kind === SignupNoticeKindEnum.HELPER;
            if (helper && game.status !== SessionStatusEnum.OPEN) {
                return null;
            }
            const [row] = yield* repo.current(claim);
            if (!isDefined(row?.notice.preferenceId) || (helper && row.notice.startsAt.getTime() !== game.startsAt.getTime())) {
                return null;
            }
            const [contact] = yield* preferences.recipients(
                and(
                    eq(signupPreference.id, row.notice.preferenceId),
                    eq(signupPreference.communityId, game.communityId),
                    eq(signupPreference.personId, claim.personId),
                    eq(signupPreference.tgUserId, row.notice.tgUserId)
                )
            );
            if (!isDefined(contact)) {
                return null;
            }
            const roster = helper || !isDefined(row.notice.automaticVersion) ? yield* seats.players(claim.sessionId) : null;
            if (roster?.known.has(claim.personId) || (helper && isDefined(roster) && !isDefined(invitations.shortage(game, roster)))) {
                return null;
            }
            const [notice] = yield* repo.start(row.notice, now, game.startsAt);
            const recipient = { ...contact, pollLocale: resolveLocale(contact.language) };
            return isDefined(notice) ? { game, notice, taken: roster?.signed.length ?? 0, recipient } : null;
        });

        const start = Effect.fn('SignupNoticeService.start')(function* (claim: Claim, now: Date) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const delivery = yield* prepare(claim, now);
                    if (!isDefined(delivery)) {
                        yield* repo.retire(claim);
                    }
                    return delivery;
                })
            );
        });

        const retry = Effect.fn('SignupNoticeService.retry')(function* (claim: Receipt) {
            if (claim.kind === SignupNoticeKindEnum.PROMPT) {
                yield* repo.dropPrompt(claim);
            } else {
                yield* repo.retry(claim);
            }
        });

        // A later poll answer or organizer edit owns a different signup version
        const release = Effect.fn('SignupNoticeService.release')(function* (notice: Notice, capacityMax: number | null) {
            const { sessionId, personId, automaticVersion } = notice;
            if (!isDefined(automaticVersion)) {
                return null;
            }
            const changed = yield* seats.setStatus(
                { sessionId, actorPersonId: personId, expectedVersion: automaticVersion },
                personId,
                SignupStatusEnum.OUT
            );
            if (!isDefined(changed)) {
                return null;
            }
            return yield* seats.fill(sessionId, capacityMax);
        });

        const receipt = Effect.fn('SignupNoticeService.receipt')(function* (notice: Receipt, messageId: number | null) {
            if (isDefined(messageId)) {
                yield* repo.received(notice, messageId);
                return null;
            }
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const open = yield* seats.lockSession(notice.sessionId);
                    const [refused] = yield* repo.refused(notice);
                    if (!isDefined(refused) || Option.isNone(open)) {
                        return null;
                    }
                    return yield* release(refused, open.value.capacityMax);
                })
            );
        });

        const answer = Effect.fn('SignupNoticeService.answer')(function* (
            sessionId: SessionIdType,
            {
                tgUserId,
                messageId,
                op,
                now
            }: { readonly tgUserId: bigint; readonly messageId: number; readonly op: 'skip' | 'yes' | 'no'; readonly now: Date }
        ) {
            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    yield* seats.lockSession(sessionId);
                    const target = yield* sessions.get(sessionId);
                    const member = Option.isSome(target) ? yield* preferences.member(tgUserId, target.value.communityId) : null;
                    if (Option.isNone(target) || !isDefined(member)) {
                        return null;
                    }
                    const game = target.value;
                    const kind = op === 'skip' ? SignupNoticeKindEnum.WEEKLY : SignupNoticeKindEnum.HELPER;
                    const [notice] = yield* repo.answer({ personId: member.personId, sessionId, kind }, { tgUserId, messageId, now });
                    if (!isDefined(notice)) {
                        return null;
                    }
                    const [slot] = op === 'skip' && isDefined(notice.preferenceId) ? yield* repo.weekday(notice.preferenceId) : [];
                    const result = {
                        game,
                        pollLocale: resolveLocale(member.language),
                        yes: member.yes,
                        no: member.no,
                        promoted: [],
                        weekday: slot?.day
                    };
                    if (!acceptsSignups(game, now)) {
                        return { ...result, status: 'late' as const };
                    }
                    if (op === 'yes') {
                        const [poll] = yield* repo.live(notice.pollId);
                        if (!isDefined(poll)) {
                            return { ...result, status: 'late' as const };
                        }
                        if (game.startsAt.getTime() !== notice.startsAt.getTime()) {
                            return { ...result, status: 'moved' as const };
                        }
                    }
                    if (op === 'skip') {
                        const promoted = yield* release(notice, game.capacityMax);
                        if (isDefined(promoted)) {
                            yield* repo.skipped(notice);
                            return { ...result, status: 'skipped' as const, promoted };
                        }
                    }
                    const roster = yield* seats.players(sessionId);
                    const { signed, keepers, waiting, rows } = roster;
                    const mine = (row: Pick<Notice, 'personId'>) => row.personId === notice.personId;
                    if (waiting.some(mine)) {
                        return { ...result, status: 'waiting' as const };
                    }
                    if (signed.some(mine) || keepers.some(mine)) {
                        const voted = (yield* votes.signedUp(sessionId)).some(mine);
                        return { ...result, status: voted ? ('voted' as const) : ('in' as const) };
                    }
                    if (op === 'yes' && !rows.some(mine)) {
                        const joined = yield* seats.seatFree(game, roster, [member.personId]);
                        return { ...result, status: joined.size > 0 ? ('joined' as const) : ('full' as const) };
                    }
                    return { ...result, status: op === 'no' && !rows.some(mine) ? ('declined' as const) : ('out' as const) };
                })
            );
        });

        const { due, candidates, claim, sent } = invitations;
        const { pending } = repo;
        return { due, candidates, claim, sent, pauses, seatWeekly, markWeekly, catchUp, pending, start, retry, receipt, answer };
    })
}) {
    static readonly layer = Layer.effect(SignupNoticeService, SignupNoticeService.make);
}
