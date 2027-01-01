import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    AliasKindEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    type AliasIdType,
    type CommunityIdType,
    type PersonIdType
} from '@rondo/contracts';
import {
    DbService,
    personAlias,
    aliasLink,
    community,
    gameEntry,
    person,
    telegramAccount,
    signup,
    SignupNoticeKindEnum,
    signupNotice,
    signupPreference
} from '@rondo/db';
import { and, eq, inArray, ne, isNotNull, sql } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';

import { AliasDecisionService } from './alias-decision.service.ts';
import { PersonService } from './person.service.ts';

interface MergeInput {
    readonly communityId: CommunityIdType;
    readonly fromPersonId: PersonIdType;
    readonly intoPersonId: PersonIdType;
    readonly actorPersonId: PersonIdType | null;
    readonly decidedBy?: bigint;
}

// merge_person raises P0001 for its explicit guards and 23505 for overlapping records
const isMergeConflict = Schema.is(
    Schema.TaggedStruct('SqlError', {
        reason: Schema.Struct({ cause: Schema.Struct({ code: Schema.Literals(['23505', 'P0001']) }) })
    })
);

export class PersonMergeService extends Context.Service<PersonMergeService>()('@rondo/core/PersonMergeService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const gamePostService = yield* GamePostService;
        const auditService = yield* AuditService;
        const aliasDecisionService = yield* AliasDecisionService;
        const personService = yield* PersonService;

        const confirmMergedNicknames = Effect.fn('PersonMergeService.confirmMergedNicknames')(function* (
            { communityId, intoPersonId, actorPersonId }: MergeInput,
            aliasIds: readonly AliasIdType[]
        ) {
            const confirmed = yield* db
                .update(personAlias)
                .set({ resolution: AliasResolutionEnum.CONFIRMED })
                .where(and(inArray(personAlias.id, [...aliasIds]), ne(personAlias.kind, AliasKindEnum.PLACEHOLDER)))
                .returning();

            for (const alias of confirmed) {
                yield* aliasDecisionService.record({ alias, personId: intoPersonId, status: AliasLinkStatusEnum.APPROVED, actorPersonId });
            }

            yield* db
                .update(personAlias)
                .set({ guestPersonId: null })
                .where(
                    and(
                        eq(personAlias.communityId, communityId),
                        eq(personAlias.personId, intoPersonId),
                        eq(personAlias.guestPersonId, intoPersonId),
                        inArray(personAlias.resolution, [AliasResolutionEnum.CONFIRMED, AliasResolutionEnum.VOTE])
                    )
                );
        });

        const merge = Effect.fn('PersonMergeService.merge')(function* (input: MergeInput) {
            return yield* db.withCommunityLock(
                { id: input.communityId },
                Effect.gen(function* () {
                    const people = [input.fromPersonId, input.intoPersonId];
                    // Enrollment takes these locks before the person foreign keys. merge_person locks both people.
                    yield* db
                        .select({ id: signupPreference.id })
                        .from(signupPreference)
                        .where(inArray(signupPreference.personId, people))
                        .orderBy(signupPreference.id)
                        .for('update');
                    const accounts = yield* db.select().from(telegramAccount).where(inArray(telegramAccount.personId, people));
                    const confirmed = yield* db
                        .select({ id: personAlias.id })
                        .from(personAlias)
                        .where(
                            and(
                                eq(personAlias.communityId, input.communityId),
                                inArray(personAlias.personId, isNotEmptyArray(accounts) ? [input.fromPersonId] : people)
                            )
                        );
                    const rejected = yield* db
                        .select({ id: aliasLink.id })
                        .from(aliasLink)
                        .where(
                            and(
                                inArray(
                                    aliasLink.aliasId,
                                    confirmed.map(({ id }) => id)
                                ),
                                inArray(aliasLink.personId, people),
                                eq(aliasLink.status, AliasLinkStatusEnum.REJECTED)
                            )
                        );

                    const erased = yield* db.$count(person, and(inArray(person.id, people), isNotNull(person.anonymizedAt)));

                    if (erased > 0) {
                        return yield* ActionFailedError.make({ failure: { code: 'person_not_found' } });
                    }

                    const [home] = yield* db
                        .select({ approver: community.approverTgUserId })
                        .from(community)
                        .where(eq(community.id, input.communityId));
                    const approver = accounts.find(({ tgUserId }) => tgUserId === home?.approver);

                    // Nobody else may put their account beside the one that speaks for the groups
                    if (isDefined(approver) && approver.tgUserId !== input.decidedBy) {
                        return yield* ActionFailedError.make({ failure: { code: 'approver_merge' } });
                    }

                    if (isNotEmptyArray(rejected)) {
                        return yield* ActionFailedError.make({ failure: { code: 'nickname_rejected' } });
                    }

                    yield* db.execute(sql`update identity.person kept set
                        preferred_locale = coalesce(kept.preferred_locale, gone.preferred_locale),
                        allow_memories = kept.allow_memories and gone.allow_memories
                        from identity.person gone where kept.id = ${input.intoPersonId}::uuid and gone.id = ${input.fromPersonId}::uuid`);

                    // The surviving person's fixed colour wins, two would refuse the merge
                    yield* db.execute(sql`delete from play_private.home_colour gone using play_private.home_colour kept
                where gone.person_id = ${input.fromPersonId}::uuid and kept.person_id = ${input.intoPersonId}::uuid
                    and kept.activity_id = gone.activity_id`);
                    // Moving a signup changes xmin. Only carry ownership across for untouched automatic seats.
                    const automatic = yield* db
                        .select({ id: signup.sessionId })
                        .from(signup)
                        .innerJoin(
                            signupNotice,
                            and(eq(signupNotice.sessionId, signup.sessionId), eq(signupNotice.personId, signup.personId))
                        )
                        .where(and(eq(signup.personId, input.fromPersonId), sql`${signup}.xmin::text = ${signupNotice.automaticVersion}`))
                        .for('update', { of: signup });
                    const owned = inArray(
                        signupNotice.sessionId,
                        automatic.map(row => row.id)
                    );
                    // An automatic seat still belongs to the account that received its skip button
                    if (isNotEmptyArray(automatic)) {
                        yield* db
                            .delete(signupNotice)
                            .where(
                                and(
                                    eq(signupNotice.personId, input.intoPersonId),
                                    eq(signupNotice.kind, SignupNoticeKindEnum.WEEKLY),
                                    owned
                                )
                            );
                    }
                    // Keep the destination account's consent and at most one answer per game
                    yield* db.execute(sql`delete from comms.signup_notice gone using comms.signup_notice kept
                        where gone.person_id = ${input.fromPersonId}::uuid and kept.person_id = ${input.intoPersonId}::uuid
                        and (gone.session_id, gone.kind) = (kept.session_id, kept.kind)`);
                    yield* db.execute(sql`delete from comms.signup_preference gone using comms.signup_preference kept
                        where gone.person_id = ${input.fromPersonId}::uuid and kept.person_id = ${input.intoPersonId}::uuid
                        and (gone.community_id, gone.weekday) = (kept.community_id, kept.weekday)`);
                    yield* db.execute(sql`select identity.merge_person(${input.fromPersonId}::uuid, ${input.intoPersonId}::uuid)`).pipe(
                        Effect.catchIf(
                            ({ cause }) => Cause.isCause(cause) && isMergeConflict(Cause.squash(cause)),
                            () => ActionFailedError.make({ failure: { code: 'records_conflict' } })
                        )
                    );
                    if (isNotEmptyArray(automatic)) {
                        yield* db
                            .update(signupNotice)
                            .set({ automaticVersion: sql`${signup}.xmin::text` })
                            .from(signup)
                            .where(
                                and(
                                    eq(signupNotice.personId, input.intoPersonId),
                                    eq(signup.personId, signupNotice.personId),
                                    eq(signup.sessionId, signupNotice.sessionId),
                                    isNotNull(signupNotice.automaticVersion),
                                    owned
                                )
                            );
                    }
                    // The database function moves columns only, and an entry names its players in its body
                    const renamed = yield* db
                        .update(gameEntry)
                        .set({ body: sql`replace(${gameEntry.body}::text, ${input.fromPersonId}, ${input.intoPersonId})::jsonb` })
                        .where(sql`strpos(${gameEntry.body}::text, ${input.fromPersonId}) > 0`)
                        .returning({ sessionId: gameEntry.sessionId });

                    for (const sessionId of new Set(renamed.map(entry => entry.sessionId))) {
                        yield* gamePostService.markStale(sessionId);
                    }

                    yield* confirmMergedNicknames(
                        input,
                        confirmed.map(({ id }) => id)
                    );
                    yield* personService.refreshNames([input.intoPersonId]);
                    yield* gamePostService.invalidateNames([input.intoPersonId]);
                    yield* auditService.record({
                        communityId: input.communityId,
                        actorPersonId: input.actorPersonId,
                        action: 'person.merge',
                        entityType: 'person',
                        entityId: input.intoPersonId,
                        diff: { from: input.fromPersonId }
                    });

                    return input.intoPersonId;
                })
            );
        });

        return { merge };
    })
}) {
    static readonly layer = Layer.effect(PersonMergeService, PersonMergeService.make);
}
