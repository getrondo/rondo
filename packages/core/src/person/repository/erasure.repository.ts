import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, type PersonIdType, AliasKindEnum } from '@rondo/contracts';
import {
    DbService,
    personAlias,
    lineupEntry,
    person,
    telegramAuthor,
    lineupDelivery,
    teamDraft,
    adminState,
    gameOffer,
    assistantMessage,
    pendingAction,
    processedUpdate,
    LineupDeliveryStatusEnum
} from '@rondo/db';
import { or, sql, type AnyColumn, and, eq, not, type SQL, isNotNull, inArray, isNull, ne } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { erasedName } from '../constant/erased-name.constant.ts';
import { erasedKey } from '../util/erased-key.util.ts';
import { isErasedKey } from '../util/is-erased-key.util.ts';

const minSearchedLength = 3;

const mentions = (column: AnyColumn, texts: readonly string[]) =>
    or(...texts.map(text => sql`strpos(lower(${column}::text), lower(${text})) > 0`));

export class ErasureRepository extends Context.Service<ErasureRepository>()('@rondo/core/ErasureRepository', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        // A nickname another player is known by too stays: it is that player's name as well
        const ownNicknames = Effect.fn('ErasureRepository.ownNicknames')(function* (personIds: readonly PersonIdType[]) {
            const ids = sql.param([...personIds]);
            const isOwn = sql`= any(${ids}::uuid[])`;
            const isOther = (column: SQL) =>
                sql`${column} <> all(${ids}::uuid[]) and ${column} is distinct from ${personAlias.guestPersonId}`;

            return yield* db
                .select()
                .from(personAlias)
                .where(
                    and(
                        eq(personAlias.kind, AliasKindEnum.NICKNAME),
                        not(isErasedKey(personAlias.aliasNorm)),
                        sql`(${personAlias.personId} ${isOwn}
                    or exists (select 1 from identity.alias_link link where link.alias_id = ${personAlias.id} and link.status = 'approved' and link.person_id ${isOwn})
                    or exists (select 1 from play.lineup_entry entry where entry.alias_id = ${personAlias.id} and entry.person_id ${isOwn}))`,
                        sql`not exists (select 1 from identity.alias_link link where link.alias_id = ${personAlias.id} and link.status = 'approved'
                    and ${isOther(sql`link.person_id`)})`,
                        sql`not exists (select 1 from play.lineup_entry entry where entry.alias_id = ${personAlias.id} and entry.resolved_by <> 'manual'
                    and ${isOther(sql`entry.person_id`)})`
                    )
                );
        });

        const maskNickname = Effect.fn('ErasureRepository.maskNickname')(function* ({
            id,
            communityId,
            aliasNorm,
            guestPersonId
        }: typeof personAlias.$inferSelect) {
            const key = erasedKey(communityId, aliasNorm);
            const anonymizedAt = yield* DateTime.nowAsDate;

            yield* db.update(personAlias).set({ alias: erasedName, aliasNorm: key }).where(eq(personAlias.id, id));
            yield* db
                .update(lineupEntry)
                .set({ raw: key })
                .where(and(eq(lineupEntry.aliasId, id), isNotNull(lineupEntry.raw)));

            if (isDefined(guestPersonId)) {
                yield* db
                    .update(person)
                    .set({ displayName: erasedName, anonymizedAt })
                    .where(
                        and(
                            eq(person.id, guestPersonId),
                            sql`not exists (select 1 from identity.telegram_account account where account.person_id = ${person.id})`,
                            sql`not exists (select 1 from identity.person_alias other where other.id <> ${id}::uuid
                        and ${person.id} in (other.person_id, other.guest_person_id))`
                        )
                    );
            }
        });

        const eraseAuthors = Effect.fn('ErasureRepository.eraseAuthors')(function* (
            personIds: readonly PersonIdType[],
            tgUserIds: readonly bigint[],
            names: readonly string[]
        ) {
            const authors = yield* db
                .select()
                .from(telegramAuthor)
                .where(
                    and(
                        not(isErasedKey(telegramAuthor.displayName)),
                        or(
                            inArray(telegramAuthor.personId, [...personIds]),
                            inArray(telegramAuthor.tgUserId, [...tgUserIds]),
                            and(
                                isNull(telegramAuthor.tgUserId),
                                isNull(telegramAuthor.personId),
                                inArray(telegramAuthor.displayName, [...names])
                            )
                        )
                    )
                );

            for (const { id, communityId, displayName } of authors) {
                const key = erasedKey(communityId, displayName);
                const [earlier] = yield* db
                    .delete(telegramAuthor)
                    .where(and(eq(telegramAuthor.communityId, communityId), eq(telegramAuthor.displayName, key)))
                    .returning();
                yield* db
                    .update(telegramAuthor)
                    .set({
                        displayName: key,
                        tgUserId: null,
                        personId: null,
                        ...(isDefined(earlier)
                            ? {
                                  messageCount: sql`${telegramAuthor.messageCount} + ${earlier.messageCount}`,
                                  firstSeenAt: sql`least(${telegramAuthor.firstSeenAt}, ${earlier.firstSeenAt.toISOString()}::timestamptz)`,
                                  lastSeenAt: sql`greatest(${telegramAuthor.lastSeenAt}, ${earlier.lastSeenAt.toISOString()}::timestamptz)`
                              }
                            : {})
                    })
                    .where(eq(telegramAuthor.id, id));
            }

            return authors.map(({ displayName }) => displayName);
        });

        // A running publish was planned with the old names: it stops before its next send and stores no receipt
        const stopPublishing = Effect.fn('ErasureRepository.stopPublishing')(function* (communityId: CommunityIdType) {
            const games = sql`(select game.id from scheduling.session game where game.community_id = ${communityId}::uuid)`;

            yield* db
                .update(teamDraft)
                .set({ publishToken: null, publishAt: null })
                .where(and(eq(teamDraft.communityId, communityId), isNotNull(teamDraft.publishToken)));
            yield* db
                .update(lineupDelivery)
                .set({ status: LineupDeliveryStatusEnum.UNCERTAIN, token: sql`gen_random_uuid()` })
                .where(and(eq(lineupDelivery.status, LineupDeliveryStatusEnum.CLAIMED), sql`${lineupDelivery.sessionId} in ${games}`));
            // The text only says whether an edit is due, and a name in it may be short or escaped
            yield* db
                .update(lineupDelivery)
                .set({ text: null })
                .where(sql`${lineupDelivery.sessionId} in ${games}`);
        });

        // A guest without a typed name is called by the host's name of that day: "<host> +N"
        const eraseGuests = Effect.fn('ErasureRepository.eraseGuests')(function* (hostIds: readonly PersonIdType[]) {
            const numbered = String.raw`^.+ (\+[0-9]+)$`;
            const guests = and(
                sql`${person.displayName} ~ ${numbered}`,
                sql`${person.id} in (select guest.person_id from scheduling.signup guest where guest.is_guest
            and guest.guest_of_person_id = any(${sql.param([...hostIds])}::uuid[]))`
            );
            const names = yield* db.select({ displayName: person.displayName }).from(person).where(guests);
            yield* db
                .update(person)
                .set({ displayName: sql`regexp_replace(${person.displayName}, ${numbered}, ${String.raw`${erasedName} \1`})` })
                .where(guests);

            return names.map(({ displayName }) => displayName).filter(name => !name.startsWith(erasedName));
        });

        const eraseTexts = Effect.fn('ErasureRepository.eraseTexts')(function* (
            personIds: readonly PersonIdType[],
            tgUserIds: readonly bigint[],
            names: readonly string[]
        ) {
            const decidedAt = yield* DateTime.nowAsDate;
            const texts = [...personIds, ...names.filter(name => name !== erasedName && name.length >= minSearchedLength)];
            const actions = yield* db
                .update(pendingAction)
                .set({
                    payload: {},
                    summary: '',
                    result: null,
                    status: sql`case when ${pendingAction.status} = 'proposed' then 'rejected' else ${pendingAction.status} end`,
                    decidedAt: sql`coalesce(${pendingAction.decidedAt}, ${decidedAt.toISOString()}::timestamptz)`
                })
                .where(
                    and(
                        ne(pendingAction.summary, ''),
                        or(
                            inArray(pendingAction.requestedByTgUserId, [...tgUserIds]),
                            inArray(pendingAction.approverTgUserId, [...tgUserIds]),
                            mentions(pendingAction.summary, texts),
                            mentions(pendingAction.payload, texts),
                            mentions(pendingAction.result, texts)
                        )
                    )
                )
                .returning({ id: pendingAction.id });
            // Names in screens can be too short to match or HTML-escaped. Keep done_at to prevent replay
            yield* db.update(processedUpdate).set({ typedReply: null }).where(isNotNull(processedUpdate.typedReply));
            // Keep the claim so a retry cannot send a second offer
            yield* db
                .update(gameOffer)
                .set({ tgUserId: null, draft: null })
                .where(or(inArray(gameOffer.tgUserId, [...tgUserIds]), mentions(gameOffer.draft, texts)));
            const states = yield* db
                .delete(adminState)
                .where(inArray(adminState.tgUserId, [...tgUserIds]))
                .returning({ id: adminState.tgUserId });
            // A mention invalidates the dialog but leaves the other admin’s offer preferences intact
            const cleared = yield* db
                .update(adminState)
                .set({ draft: {}, awaiting: null, messageId: null, expiresAt: decidedAt, revision: sql`${adminState.revision} + 1` })
                .where(or(mentions(adminState.draft, texts), mentions(adminState.awaiting, texts)) ?? sql`false`)
                .returning({ id: adminState.tgUserId });
            const conversation = yield* db
                .delete(assistantMessage)
                .where(or(inArray(assistantMessage.tgUserId, [...tgUserIds]), mentions(assistantMessage.content, texts)))
                .returning({ id: assistantMessage.id });

            return { pendingActions: actions.length, adminStates: states.length + cleared.length, assistantMessages: conversation.length };
        });

        return { ownNicknames, maskNickname, eraseAuthors, stopPublishing, eraseGuests, eraseTexts };
    })
}) {
    static readonly layer = Layer.effect(ErasureRepository, ErasureRepository.make);
}
