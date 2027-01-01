import { isDefined } from '@rnw-community/shared';
import {
    type TelegramSnapshotInterface,
    HandSquadService,
    VoteLinkService,
    AliasService,
    RosterService,
    PersonService,
    NicknameMaskService,
    instantToLocalDate
} from '@rondo/core';
import { DbService } from '@rondo/db';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { numberPosts } from '../../plan/util/number-posts.util.ts';
import { planChats } from '../../plan/util/plan-chats.util.ts';
import { DuplicateVenueNameError } from '../error/duplicate-venue-name.error.ts';
import { CommunityRepository } from '../repository/community.repository.ts';
import { HistoryRepository } from '../repository/history.repository.ts';

import { LiveChatService } from './live-chat.service.ts';
import { PersonImportService } from './person-import.service.ts';
import { SessionImportService } from './session-import.service.ts';

import type { ChatContentInterface } from '../../export/interface/chat-content.interface.ts';
import type { ImportPlanInterface } from '../../plan/interface/import-plan.interface.ts';
import type { CommunitySettingsSchema } from '@rondo/contracts';

const assertUniqueVenueNames = (
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
): Effect.Effect<void, DuplicateVenueNameError> => {
    const keysByName = new Map<string, string[]>();

    for (const { name, key } of config.venues) {
        keysByName.set(name, [...(keysByName.get(name) ?? []), key]);
    }

    const duplicate = keysByName.entries().find(([, keys]) => keys.length > 1);

    return isDefined(duplicate) ? Effect.fail(DuplicateVenueNameError.make({ venueName: duplicate[0], keys: duplicate[1] })) : Effect.void;
};

interface LoadOptions {
    readonly fileSha256: string;
    readonly snapshot?: TelegramSnapshotInterface | undefined;
    readonly allowRemoval?: boolean | undefined;
    readonly acknowledgeLive?: boolean | undefined;
}

interface ExportContent extends ChatContentInterface {
    readonly config: typeof CommunitySettingsSchema.fields.ingest.schema.Type;
    readonly fileSha256: string;
    readonly allowRemoval?: boolean;
    readonly acknowledgeLive?: boolean;
    readonly otherChats?: readonly ChatContentInterface[];
}

export class ImportService extends Context.Service<ImportService>()('@rondo/ingest-telegram/ImportService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const liveChatService = yield* LiveChatService;
        const handSquadService = yield* HandSquadService;
        const voteLinkService = yield* VoteLinkService;
        const aliasService = yield* AliasService;
        const rosterService = yield* RosterService;
        const personService = yield* PersonService;
        const nicknameMaskService = yield* NicknameMaskService;
        const communityRepository = yield* CommunityRepository;
        const personImportService = yield* PersonImportService;
        const sessionImportService = yield* SessionImportService;
        const historyRepository = yield* HistoryRepository;

        const loadPlan = Effect.fn('ImportService.loadPlan')(function* (
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            imported: ImportPlanInterface,
            { fileSha256, snapshot: importedSnapshot, allowRemoval, acknowledgeLive }: LoadOptions
        ) {
            yield* assertUniqueVenueNames(config);
            yield* liveChatService.assertBeforeLive(
                config,
                imported.sessions.map(({ localDate }) => localDate),
                acknowledgeLive === true
            );

            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const communityId = yield* communityRepository.upsertCommunity(config);
                    const { plan, snapshot } = yield* personImportService.maskErased(communityId, imported, importedSnapshot);
                    const context = { communityId, config, plan, snapshot, allowRemoval };
                    yield* communityRepository.purgePreviousImport(communityId);
                    const reference = yield* communityRepository.upsertReference(context);
                    const accounts = yield* personImportService.loadAccounts(context);
                    const released = yield* voteLinkService.release(communityId);
                    const known = yield* aliasService.directory(communityId);
                    const aliases = yield* personImportService.insertPeople(context, known);
                    const directory = yield* aliasService.directory(communityId);
                    const sessions = yield* sessionImportService.loadSessions(context, reference, directory);
                    const votes = yield* historyRepository.insertVotes(context, directory, sessions.sessionIds);
                    yield* aliasService.countOccurrences(communityId);
                    const approved = yield* aliasService.applyApproved(communityId);
                    const links = yield* voteLinkService.link(communityId, isDefined(config.otherChats));
                    yield* handSquadService.markUndecidedTeams(communityId);
                    yield* rosterService.alignGuests(communityId);
                    yield* personImportService.removeUnusedNicknames(communityId);
                    yield* personService.refreshNames(released);
                    yield* nicknameMaskService.scrubEntries(communityId);
                    const fixtures = yield* communityRepository.insertMoneyAndLeague(context, reference.venueIdByKey);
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
                    yield* historyRepository.recordProvenance(context, { fileSha256, sessionIds: sessions.sessionIds, stats });

                    return stats;
                })
            );
        });

        const importMessages = Effect.fn('ImportService.importMessages')(function* ({
            config,
            messages,
            fileSha256,
            snapshot,
            allowRemoval,
            acknowledgeLive,
            otherChats
        }: ExportContent) {
            const now = yield* DateTime.nowAsDate;
            const lastSent = messages.findLast(message => isDefined(message.sentAt))?.sentAt ?? now;
            const asOf = instantToLocalDate(lastSent, config.timeZone);

            return yield* db.withCommunityLock(
                { slug: config.slug, historyImport: true },
                Effect.gen(function* () {
                    yield* liveChatService.assertKnownChats(config);
                    const numbered = [
                        { messages, snapshot },
                        ...(otherChats ?? []).map((content, index) => numberPosts(index + 1, content))
                    ];
                    const [main = { messages, snapshot }, ...others] = yield* liveChatService.withoutBotPosts(config, numbered);
                    const all = planChats({ config, main, others, asOf });
                    const stats = yield* loadPlan(config, all.plan, {
                        fileSha256,
                        snapshot: Option.getOrUndefined(all.snapshot),
                        allowRemoval,
                        acknowledgeLive
                    });

                    return { ...stats, review: all.review };
                })
            );
        });

        return { importMessages, loadPlan };
    })
}) {
    static readonly layer = Layer.effect(ImportService, ImportService.make);
}
