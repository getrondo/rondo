import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { SessionIdSchema, type SessionIdType, type CommunityIdType, RecordSourceEnum, SessionStatusEnum } from '@rondo/contracts';
import {
    DbService,
    lineupEntry,
    teamMember,
    teamColor,
    team,
    session,
    AssignedByEnum,
    EntryResolutionEnum,
    GamePostKindEnum
} from '@rondo/db';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { badgeOfEmoji } from '../../@generic/util/badge-of-emoji.util.ts';
import { badgeOfRow } from '../../@generic/util/badge-of-row.util.ts';
import { AliasService } from '../../alias/service/alias.service.ts';
import { aliasesIn } from '../../alias/util/aliases-in.util.ts';
import { PublishClaimService } from '../../lineup/service/publish-claim.service.ts';
import { RosterService } from '../../lineup/service/roster.service.ts';
import { NicknameMaskService } from '../../person/service/nickname-mask.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { ResultService } from '../../record/service/result.service.ts';
import { TeamDraftService } from '../../team/service/team-draft.service.ts';
import { entriesOf } from '../util/entries-of.util.ts';

import type { LineupFactInterface } from '../../message/interface/lineup-fact.interface.ts';

const ChangedSchema = Schema.Struct({ rows: Schema.Array(Schema.Struct({ session_id: SessionIdSchema })) });

interface LiveLineup {
    readonly communityId: CommunityIdType;
    readonly sessionId: SessionIdType;
    readonly lineup: LineupFactInterface;
    readonly senderName: string;
    readonly chatId?: number;
}

export class HandSquadService extends Context.Service<HandSquadService>()('@rondo/core/HandSquadService', {
    make: Effect.gen(function* () {
        const rosterService = yield* RosterService;
        const db = yield* DbService;
        const aliasService = yield* AliasService;
        const nicknameMaskService = yield* NicknameMaskService;
        const resultService = yield* ResultService;
        const publishClaimService = yield* PublishClaimService;
        const teamDraftService = yield* TeamDraftService;
        const gamePostService = yield* GamePostService;

        const markUndecidedTeams = Effect.fn('HandSquadService.markUndecidedTeams')(function* (communityId: CommunityIdType) {
            const result = yield* db.execute(sql`
        update play.lineup_entry entry set is_team_undecided = not entry.is_team_undecided
        from identity.person_alias alias
        where alias.id = entry.alias_id and alias.community_id = ${communityId}::uuid and entry.is_team_undecided <> (
            alias.kind = 'placeholder' and not entry.is_guest and entry.person_id is not null and entry.resolved_by in ('vote', 'alias')
            and exists (
                select 1 from play.lineup_entry twin where twin.session_id = entry.session_id and twin.alias_id = entry.alias_id
                    and not twin.is_guest and twin.team_ordinal <> entry.team_ordinal
            )
        )
        returning entry.session_id
    `);
            const { rows } = yield* Schema.decodeUnknownEffect(ChangedSchema)(result);

            yield* rosterService.sync([...new Set(rows.map(row => row.session_id))]);
        });

        const hasMainRoster = Effect.fn('HandSquadService.hasMainRoster')(function* (sessionId: SessionIdType) {
            const squad = yield* db
                .select({ id: lineupEntry.id })
                .from(lineupEntry)
                .where(and(eq(lineupEntry.sessionId, sessionId), isNull(lineupEntry.chatId), gt(lineupEntry.teamOrdinal, 0)))
                .limit(1);
            const published = yield* db
                .select({ teamId: teamMember.teamId })
                .from(teamMember)
                .where(and(eq(teamMember.sessionId, sessionId), eq(teamMember.assignedBy, AssignedByEnum.BALANCER)))
                .limit(1);

            return isNotEmptyArray([...squad, ...published]);
        });

        const storeLineup = Effect.fn('HandSquadService.storeLineup')(function* ({
            communityId,
            sessionId,
            lineup: posted,
            senderName,
            chatId
        }: LiveLineup) {
            const [lineup = posted] = yield* nicknameMaskService.maskLineups(communityId, [posted]);
            const known = yield* aliasService.directory(communityId);

            yield* aliasService.ensure({ communityId, source: RecordSourceEnum.BOT, aliases: aliasesIn([lineup], known, senderName) });
            const directory = yield* aliasService.directory(communityId);
            const previous = yield* db.delete(lineupEntry).where(eq(lineupEntry.sessionId, sessionId)).returning();
            const manual = previous.filter(entry => entry.resolvedBy === EntryResolutionEnum.MANUAL);

            const entries = entriesOf({ sessionId, lineup, directory, manual }).map(entry =>
                entry.messageId === lineup.messageId ? Object.assign(entry, { chatId }) : entry
            );

            yield* db.insert(lineupEntry).values(entries);
            yield* aliasService.countOccurrences(communityId);
            yield* aliasService.markShared(communityId);
            yield* aliasService.applyApproved(communityId);
            yield* markUndecidedTeams(communityId);
            yield* rosterService.alignGuests(communityId);
            yield* nicknameMaskService.scrubEntries(communityId);
            yield* rosterService.sync([sessionId]);
        });

        // Another chat cannot replace the main roster. No chat can replace a result or a publication in progress
        const store = Effect.fn('HandSquadService.store')(function* (input: LiveLineup) {
            const { sessionId, communityId, lineup, chatId } = input;
            if (isDefined(chatId) && (yield* hasMainRoster(sessionId))) {
                return false;
            }
            if ((yield* resultService.hasResult(sessionId)) || (yield* publishClaimService.isPublishing(sessionId))) {
                return false;
            }

            const colors = yield* db.select().from(teamColor).where(eq(teamColor.communityId, communityId));

            yield* db.delete(team).where(eq(team.sessionId, sessionId));
            yield* db.insert(team).values(
                lineup.teams.map(({ ordinal, emoji }) => ({
                    sessionId,
                    ordinal,
                    colorId: (
                        colors.find(color => color.emoji === emoji) ??
                        colors.find(color => badgeOfRow(color)?.colour === badgeOfEmoji(emoji)?.colour)
                    )?.id,
                    publishedAt: lineup.postedAt
                }))
            );

            yield* storeLineup(input);
            yield* teamDraftService.reseed(communityId, sessionId);
            const status = lineup.localDate < lineup.postedDate ? SessionStatusEnum.PLAYED : SessionStatusEnum.LOCKED;
            yield* db
                .update(session)
                .set({ status })
                .where(and(eq(session.id, sessionId), ne(session.status, SessionStatusEnum.PLAYED)));

            yield* gamePostService.markStale(sessionId, GamePostKindEnum.LIST);

            return true;
        });

        return { store, markUndecidedTeams };
    })
}) {
    static readonly layer = Layer.effect(HandSquadService, HandSquadService.make);
}
