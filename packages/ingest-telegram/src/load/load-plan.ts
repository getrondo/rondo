import { isDefined } from '@rnw-community/shared';
import {
    HandSquadService,
    AliasService,
    VoteLinkService,
    type TelegramSnapshotInterface,
    PersonService,
    NicknameMaskService,
    RosterService
} from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Effect from 'effect/Effect';

import { assertBeforeLive } from './assert-before-live';
import { loadAccounts } from './load-accounts';
import { assertUniqueVenueNames, purgePreviousImport, upsertCommunity, upsertReference } from './load-community';
import { insertMoneyAndLeague } from './load-league';
import { insertPeople } from './load-people';
import { recordProvenance } from './load-provenance';
import { loadSessions } from './load-sessions';
import { insertVotes } from './load-votes';
import { maskErased } from './mask-plan';
import { removeUnusedNicknames } from './remove-unused-nicknames';

import type { ImportPlan } from '../extract/assemble-plan';
import type { CommunitySettingsSchema } from '@rondo/contracts';

interface LoadOptions {
    readonly fileSha256: string;
    readonly snapshot?: TelegramSnapshotInterface | undefined;
    readonly allowRemoval?: boolean | undefined;
    readonly acknowledgeLive?: boolean | undefined;
}

export const loadPlan = Effect.fn('IngestTelegram.loadPlan')(function* (
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    imported: ImportPlan,
    { fileSha256, snapshot: importedSnapshot, allowRemoval, acknowledgeLive }: LoadOptions
) {
    const handSquadService = yield* HandSquadService;

    const voteLinkService = yield* VoteLinkService;
    const aliasService = yield* AliasService;
    const db = yield* DbService;

    yield* assertUniqueVenueNames(config);
    yield* assertBeforeLive(
        config,
        imported.sessions.map(({ localDate }) => localDate),
        acknowledgeLive === true
    );

    return yield* db.transaction(transaction =>
        Effect.gen(function* () {
            const rosterService = yield* RosterService;
            const personService = yield* PersonService;
            const nicknameMaskService = yield* NicknameMaskService;

            const communityId = yield* upsertCommunity(transaction, config);
            const { plan, snapshot } = yield* maskErased(communityId, imported, importedSnapshot);
            const context = { transaction, communityId, config, plan, snapshot, allowRemoval };
            yield* purgePreviousImport(transaction, communityId);
            const reference = yield* upsertReference(context);
            const accounts = yield* loadAccounts(context);
            const released = yield* voteLinkService.release(communityId);
            const known = yield* aliasService.directory(communityId);
            const aliases = yield* insertPeople(context, known);
            const directory = yield* aliasService.directory(communityId);
            const sessions = yield* loadSessions(context, reference, directory);
            const votes = yield* insertVotes(context, directory, sessions.sessionIds);
            yield* aliasService.countOccurrences(communityId);
            const approved = yield* aliasService.applyApproved(communityId);
            const links = yield* voteLinkService.link(communityId, isDefined(config.otherChats));
            yield* handSquadService.markUndecidedTeams(communityId);
            yield* rosterService.alignGuests(communityId);
            yield* removeUnusedNicknames(context);
            yield* personService.refreshNames(released);
            yield* nicknameMaskService.scrubEntries(communityId);
            const fixtures = yield* insertMoneyAndLeague(context, reference.venueIdByKey);
            const stats = {
                sessions: plan.sessions.length,
                ambiguousDates: sessions.ambiguousDates,
                teams: sessions.teams,
                entries: sessions.entries,
                unassignedGuestRequests: sessions.unassignedGuestRequests,
                accounts,
                votes,
                approvedEntries: approved,
                aliasLinks: links.aliases,
                segmentLinks: links.segments,
                sharedEntries: links.sharedEntries,
                extendedEntries: links.extended,
                otherChatLinks: links.others,
                aliases,
                authors: plan.facts.authors.length,
                priceRules: plan.prices.length,
                fixtures
            };
            yield* recordProvenance(context, { fileSha256, sessionIds: sessions.sessionIds, stats });

            return stats;
        })
    );
});
