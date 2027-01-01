import { MembershipStatusEnum, SessionStatusEnum, VoteChoiceEnum, type SessionIdType, type CommunityIdType } from '@rondo/contracts';
import {
    DbService,
    activity,
    attendance,
    AttendanceOutcomeEnum,
    signupNotice as notices,
    SignupNoticeKindEnum as Kind,
    membership,
    session,
    signupPreference as preference,
    telegramAccount,
    telegramPoll,
    sentPoll,
    signup
} from '@rondo/db';
import { and, inArray, sql, eq, gt, isNull, lt, or, exists, notExists, notInArray, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { addMillis } from '../../@generic/util/add-millis.util.ts';
import { latestVotes } from '../../post/util/latest-votes.util.ts';
import { footballSession } from '../../session/constant/football-session.constant.ts';
import { helperDay } from '../constant/helper-day.constant.ts';
import { signupVersion } from '../constant/signup-version.constant.ts';

type Notice = typeof notices.$inferSelect;
type Receipt = Pick<Notice, 'sessionId' | 'tgUserId' | 'kind'>;
type Claim = Pick<Notice, 'personId' | 'sessionId' | 'kind'>;
const key = ({ sessionId, personId, kind }: Claim) =>
    and(eq(notices.sessionId, sessionId), eq(notices.kind, kind), eq(notices.personId, personId));
const pendingReceipt = ({ sessionId, tgUserId, kind }: Receipt) =>
    and(
        eq(notices.sessionId, sessionId),
        eq(notices.tgUserId, tgUserId),
        eq(notices.kind, kind),
        isNotNull(notices.claimedAt),
        isNull(notices.messageId),
        isNull(notices.answeredAt)
    );
const unclaimed = and(isNull(notices.claimedAt), eq(notices.retired, false));
const invitations = (id: SessionIdType) => and(eq(notices.sessionId, id), eq(notices.kind, Kind.HELPER));

export class SignupNoticeRepository extends Context.Service<SignupNoticeRepository>()('@rondo/core/SignupNoticeRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const publicPoll = and(sentPoll, lt(telegramPoll.chatId, 0n), isNull(telegramPoll.closedAt));
        const due = Effect.fn('SignupNoticeRepository.due')(function* (now: Date) {
            const prompted = db
                .select()
                .from(notices)
                .where(and(eq(notices.sessionId, session.id), eq(notices.kind, Kind.PROMPT)));
            const helpers = db
                .select()
                .from(preference)
                .where(and(eq(preference.communityId, session.communityId), eq(preference.weekday, helperDay)));
            return yield* db
                .select({
                    id: session.id,
                    status: session.status,
                    startsAt: session.startsAt,
                    prompt: sql<boolean>`${exists(helpers)} and ${notExists(prompted)}`
                })
                .from(session)
                .innerJoin(activity, footballSession)
                .innerJoin(telegramPoll, eq(telegramPoll.sessionId, session.id))
                .where(
                    and(inArray(session.status, [SessionStatusEnum.OPEN, SessionStatusEnum.FULL]), gt(session.startsAt, now), publicPoll)
                )
                .orderBy(session.startsAt);
        });

        const pauses = Effect.fn('SignupNoticeRepository.pauses')(function* (now: Date, limit: number) {
            const vote = latestVotes(db);
            const recent = sql`order by ${session.startsAt} desc, ${notices.sessionId}`;
            const missed = sql<boolean>`bool_or(${attendance.outcome} = ${AttendanceOutcomeEnum.NO_SHOW}) is true`;
            const skip = sql`coalesce(${vote.choice} = ${VoteChoiceEnum.NO}, ${notices.skipped})`;
            const ignored = sql`${notices.answeredAt} is null and ${vote.choice} is null`;
            const consecutive = (fact: ReturnType<typeof sql>, n: number) =>
                sql`(array_agg(${fact} ${recent}))[1:${n}] = array_fill(true, array[${n}::int])`;
            return yield* db
                .select({
                    id: preference.id,
                    communityId: preference.communityId,
                    weekday: preference.weekday,
                    missed
                })
                .from(preference)
                .innerJoin(notices, eq(preference.id, notices.preferenceId))
                .innerJoin(session, eq(session.id, notices.sessionId))
                .leftJoin(vote, and(eq(vote.sessionId, session.id), eq(vote.personId, notices.personId)))
                .leftJoin(attendance, and(eq(attendance.sessionId, session.id), eq(attendance.personId, notices.personId)))
                .where(
                    and(
                        eq(session.status, SessionStatusEnum.PLAYED),
                        eq(notices.refused, false),
                        gt(notices.startsAt, addMillis(now, -180 * 86_400_000)),
                        sql`(${preference.weekday} <> ${helperDay} or (${notices.claimedAt} is not null and ${notices.startsAt} = ${session.startsAt}))`
                    )
                )
                .groupBy(preference.id)
                .having(sql`case when ${preference.weekday} = ${helperDay} then ${consecutive(ignored, 3)}
                            else ${missed} or ${consecutive(skip, 2)} end`)
                .orderBy(preference.id)
                .limit(limit);
        });
        const wave = (id: SessionIdType) =>
            db
                .select({ messageId: notices.messageId, refused: notices.refused })
                .from(notices)
                .innerJoin(session, and(eq(session.id, notices.sessionId), eq(session.startsAt, notices.startsAt)))
                .where(and(invitations(id), eq(notices.retired, false)));

        const organizer = Effect.fn('SignupNoticeRepository.organizer')(function* (
            sessionId: SessionIdType,
            communityId: CommunityIdType,
            tgUserId: bigint
        ) {
            const account = eq(telegramAccount.tgUserId, tgUserId);
            const member = and(eq(membership.communityId, communityId), eq(membership.personId, telegramAccount.personId));
            const active = or(isNull(membership.status), eq(membership.status, MembershipStatusEnum.ACTIVE));
            const [poll] = yield* db
                .select({ id: telegramPoll.pollId, personId: telegramAccount.personId })
                .from(telegramPoll)
                .innerJoin(telegramAccount, account)
                .leftJoin(membership, member)
                .where(and(eq(telegramPoll.sessionId, sessionId), publicPoll, active))
                .limit(1);

            return poll;
        });

        const helpers = (sessionId: SessionIdType, communityId: CommunityIdType) => {
            const attempts = db
                .select()
                .from(notices)
                .where(and(invitations(sessionId), eq(notices.personId, preference.personId)));
            const filter = and(eq(preference.communityId, communityId), eq(preference.weekday, helperDay), notExists(attempts));
            const order = sql`(select max(${notices.claimedAt}) from ${notices}
                where ${notices.preferenceId} = ${preference.id}) asc nulls first`;

            return db.select({ id: preference.id }).from(preference).where(filter).orderBy(order, preference.id);
        };
        const insert = (rows: (typeof notices.$inferInsert)[]) =>
            db.insert(notices).values(rows).onConflictDoNothing().returning({ id: notices.personId });
        const polls = (sessionId: SessionIdType) =>
            db
                .select()
                .from(telegramPoll)
                .where(and(eq(telegramPoll.sessionId, sessionId), sentPoll, lt(telegramPoll.chatId, 0n)))
                .limit(2);
        const live = (pollId: string) =>
            db
                .select({ id: telegramPoll.pollId })
                .from(telegramPoll)
                .where(and(publicPoll, eq(telegramPoll.pollId, pollId)));
        const covered = (communityId: CommunityIdType, localDate: string) =>
            db
                .select({ id: notices.personId })
                .from(notices)
                .innerJoin(session, eq(session.id, notices.sessionId))
                .where(
                    and(
                        eq(session.communityId, communityId),
                        eq(session.localDate, localDate),
                        eq(notices.kind, Kind.WEEKLY),
                        notInArray(session.status, [SessionStatusEnum.CANCELLED, SessionStatusEnum.MOVED])
                    )
                );

        const pending = (sessionId: SessionIdType) =>
            db
                .select({ sessionId: notices.sessionId, kind: notices.kind, personId: notices.personId })
                .from(notices)
                .where(and(eq(notices.sessionId, sessionId), unclaimed))
                .orderBy(notices.preferenceId, notices.personId)
                .limit(32);
        const current = (claim: Claim) =>
            db
                .select({ notice: notices })
                .from(notices)
                .innerJoin(telegramPoll, and(eq(telegramPoll.pollId, notices.pollId), eq(telegramPoll.sessionId, notices.sessionId)))
                .leftJoin(signup, and(eq(signup.sessionId, notices.sessionId), eq(signup.personId, notices.personId)))
                .where(and(key(claim), unclaimed, publicPoll, sql`${signupVersion} is not distinct from ${notices.automaticVersion}`));
        const start = (notice: Notice, now: Date, startsAt: Date) =>
            db
                .update(notices)
                .set({ claimedAt: now, startsAt })
                .where(and(key(notice), unclaimed, isNotNull(notices.preferenceId)))
                .returning();
        const retire = (claim: Claim) =>
            db
                .update(notices)
                .set({ retired: true })
                .where(and(key(claim), unclaimed));
        const retry = (claim: Receipt) => db.update(notices).set({ claimedAt: null }).where(pendingReceipt(claim));
        const dropPrompt = (claim: Receipt) => db.delete(notices).where(pendingReceipt(claim));
        const received = (claim: Receipt, messageId: number) => db.update(notices).set({ messageId }).where(pendingReceipt(claim));
        const refused = (claim: Receipt) => db.update(notices).set({ refused: true }).where(pendingReceipt(claim)).returning();
        const weekday = (id: string) => db.select({ day: preference.weekday }).from(preference).where(eq(preference.id, id));
        const skipped = (claim: Claim) => db.update(notices).set({ skipped: true }).where(key(claim));
        const answer = (
            claim: Claim,
            { tgUserId, messageId, now }: { readonly tgUserId: bigint; readonly messageId: number; readonly now: Date }
        ) =>
            db
                .update(notices)
                .set({ answeredAt: now, messageId })
                .where(
                    and(
                        eq(notices.tgUserId, tgUserId),
                        key(claim),
                        isNotNull(notices.claimedAt),
                        eq(notices.refused, false),
                        or(isNull(notices.messageId), eq(notices.messageId, messageId)),
                        isNull(notices.answeredAt)
                    )
                )
                .returning();

        return {
            due,
            pauses,
            wave,
            organizer,
            helpers,
            insert,
            polls,
            live,
            covered,
            pending,
            current,
            start,
            retire,
            retry,
            dropPrompt,
            received,
            refused,
            weekday,
            skipped,
            answer
        };
    })
}) {
    static readonly layer = Layer.effect(SignupNoticeRepository, SignupNoticeRepository.make);
}
