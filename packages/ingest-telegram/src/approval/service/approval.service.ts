import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, AliasLinkMethodEnum, AliasLinkStatusEnum, RecordSourceEnum } from '@rondo/contracts';
import { HandSquadService, AliasService, RosterService, NicknameMaskService, erasedName } from '@rondo/core';
import { requireStored, DbService, telegramAccount, person, personAlias, aliasLink, community, session, lineupEntry } from '@rondo/db';
import { eq, sql, and, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateFileError } from '../../@generic/error/private-file.error.ts';

import type { ApprovalRowInterface } from '../interface/approval-row.interface.ts';

const dayOf = ({ date, chatId }: { readonly date: string; readonly chatId?: number | null | undefined }): string =>
    `${date}|${chatId ?? 'main'}`;

interface Approvals {
    readonly slug: string;
    readonly rows: readonly ApprovalRowInterface[];
    readonly decidedAt: Date;
}

const groupApprovals = (rows: readonly ApprovalRowInterface[]): Map<string, ApprovalRowInterface[]> => {
    const groups = new Map<string, ApprovalRowInterface[]>();

    for (const row of rows) {
        const key = `${row.aliasNorm}|${row.tgUserId}`;
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }

    return groups;
};

export class ApprovalService extends Context.Service<ApprovalService>()('@rondo/ingest-telegram/ApprovalService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const handSquadService = yield* HandSquadService;
        const aliasService = yield* AliasService;
        const rosterService = yield* RosterService;
        const nicknameMaskService = yield* NicknameMaskService;

        const ensurePerson = Effect.fn('ApprovalService.ensurePerson')(function* (tgUserId: bigint, nickname: string) {
            const [returned] = yield* db
                .insert(telegramAccount)
                .values({ tgUserId, firstName: '' })
                .onConflictDoUpdate({ target: telegramAccount.tgUserId, set: { tgUserId } })
                .returning({ personId: telegramAccount.personId });

            const account = yield* requireStored(returned);
            if (isDefined(account.personId)) {
                return account.personId;
            }

            const [created] = yield* db
                .insert(person)
                .values({ displayName: nickname, source: RecordSourceEnum.IMPORT })
                .returning({ id: person.id });
            const personId = yield* requireStored(created?.id);
            yield* db.update(telegramAccount).set({ personId }).where(eq(telegramAccount.tgUserId, tgUserId));

            return personId;
        });

        const ensureAlias = Effect.fn('ApprovalService.ensureAlias')(function* (
            communityId: CommunityIdType,
            { aliasNorm, nickname }: ApprovalRowInterface
        ) {
            const [stored] = yield* db
                .insert(personAlias)
                .values({ communityId, alias: nickname, aliasNorm })
                .onConflictDoUpdate({ target: [personAlias.communityId, personAlias.aliasNorm], set: { aliasNorm } })
                .returning({ id: personAlias.id });

            return yield* requireStored(stored?.id);
        });

        const storeDays = Effect.fn('ApprovalService.storeDays')(function* (
            link: Pick<typeof aliasLink.$inferInsert, 'communityId' | 'aliasId' | 'personId'>,
            dates: readonly string[],
            decidedAt: Date
        ) {
            yield* db.execute(sql`
        with days as (select range_agg(daterange(day, day, '[]')) as approved from unnest(${sql.param(dates)}::date[]) day),
        rejected as (
            delete from identity.alias_link link using days
            where link.alias_id = ${link.aliasId}::uuid and link.person_id = ${link.personId}::uuid
                and link.status = 'rejected' and link.during && days.approved
            returning link.*
        )
        insert into identity.alias_link (id, community_id, alias_id, person_id, during, method, status, decided_by, decided_at)
        select gen_random_uuid(), community_id, alias_id, person_id, unnest(datemultirange(during) - approved), method, status, decided_by, decided_at
        from rejected, days
    `);
            const stored = yield* db
                .insert(aliasLink)
                .values(
                    dates.map(date => ({
                        communityId: link.communityId,
                        aliasId: link.aliasId,
                        personId: link.personId,
                        during: `[${date},${date}]`,
                        method: AliasLinkMethodEnum.OWNER_LIST,
                        status: AliasLinkStatusEnum.APPROVED,
                        decidedAt
                    }))
                )
                .onConflictDoNothing()
                .returning({ id: aliasLink.id });

            return stored.length;
        });

        const overlapDates = Effect.fn('ApprovalService.overlapDates')(function* (
            communityId: CommunityIdType,
            rows: readonly ApprovalRowInterface[]
        ) {
            const other = alias(aliasLink, 'other');
            const overlaps = yield* db
                .selectDistinct({ date: sql<string>`lower(${aliasLink.during})::text` })
                .from(aliasLink)
                .innerJoin(
                    other,
                    and(
                        eq(other.aliasId, aliasLink.aliasId),
                        ne(other.personId, aliasLink.personId),
                        eq(other.status, AliasLinkStatusEnum.APPROVED),
                        sql`${other.during} && ${aliasLink.during}`
                    )
                )
                .where(
                    and(
                        eq(aliasLink.communityId, communityId),
                        eq(aliasLink.status, AliasLinkStatusEnum.APPROVED),
                        eq(aliasLink.method, AliasLinkMethodEnum.OWNER_LIST)
                    )
                );
            const listed = new Set(rows.map(({ date }) => date));

            return overlaps
                .map(({ date }) => date)
                .filter(date => listed.has(date))
                .toSorted();
        });

        const loadApprovals = Effect.fn('ApprovalService.loadApprovals')(function* ({ slug, rows, decidedAt }: Approvals) {
            return yield* db.withCommunityLock(
                { slug },
                Effect.gen(function* () {
                    const [home] = yield* db.select({ id: community.id }).from(community).where(eq(community.slug, slug));
                    if (!isDefined(home)) {
                        return yield* PrivateFileError.make({
                            reason: 'Unknown community. Check the slug in the community config or import the community first.'
                        });
                    }
                    const communityId = home.id;
                    const keyOf = yield* nicknameMaskService.load(communityId);
                    const masked = rows.map(row =>
                        Option.match(keyOf(row.aliasNorm), {
                            onNone: () => row,
                            onSome: aliasNorm => ({ ...row, nickname: erasedName, aliasNorm })
                        })
                    );
                    let stored = 0;

                    for (const group of groupApprovals(masked).values()) {
                        for (const first of group.slice(0, 1)) {
                            const personId = yield* ensurePerson(first.tgUserId, first.nickname);
                            const aliasId = yield* ensureAlias(communityId, first);
                            const dates = [...new Set(group.map(({ date }) => date))];
                            stored += yield* storeDays({ communityId, aliasId, personId }, dates, decidedAt);
                        }
                    }

                    const pinned = yield* aliasService.applyApproved(communityId);
                    yield* handSquadService.markUndecidedTeams(communityId);
                    yield* rosterService.alignGuests(communityId);

                    return { rows: rows.length, stored, pinned, overlapDates: yield* overlapDates(communityId, rows) };
                })
            );
        });

        const compareApprovals = Effect.fn('ApprovalService.compareApprovals')(function* (
            slug: string,
            rows: readonly ApprovalRowInterface[]
        ) {
            const stored = yield* db
                .select({
                    aliasNorm: personAlias.aliasNorm,
                    date: session.localDate,
                    messageId: lineupEntry.messageId,
                    chatId: lineupEntry.chatId,
                    tgUserId: telegramAccount.tgUserId
                })
                .from(lineupEntry)
                .innerJoin(session, eq(session.id, lineupEntry.sessionId))
                .innerJoin(community, eq(community.id, session.communityId))
                .innerJoin(personAlias, eq(personAlias.id, lineupEntry.aliasId))
                .leftJoin(telegramAccount, eq(telegramAccount.personId, lineupEntry.personId))
                .where(and(eq(community.slug, slug), eq(lineupEntry.isGuest, false), ne(lineupEntry.teamOrdinal, 0)));
            const linked = new Set(stored.map(row => `${row.aliasNorm}|${dayOf(row)}|${row.tgUserId}`));
            const named = new Set(stored.map(row => `${row.aliasNorm}|${dayOf(row)}`));
            const messages = new Set(stored.map(row => `${dayOf(row)}|${row.messageId}`));
            const changed = rows.filter(row => !linked.has(`${row.aliasNorm}|${dayOf(row)}|${row.tgUserId}`));

            return {
                rows: rows.length,
                kept: rows.length - changed.length,
                linkedToOther: changed.filter(row => named.has(`${row.aliasNorm}|${dayOf(row)}`)).length,
                nicknameGone: changed.filter(row => !named.has(`${row.aliasNorm}|${dayOf(row)}`)).length,
                otherMessage: rows.filter(row => !messages.has(`${dayOf(row)}|${row.messageId}`)).length,
                changedMessageIds: [...new Set(changed.map(({ messageId }) => messageId))]
            };
        });

        return { loadApprovals, compareApprovals };
    })
}) {
    static readonly layer = Layer.effect(ApprovalService, ApprovalService.make);
}
