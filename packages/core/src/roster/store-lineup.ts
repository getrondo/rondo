import { DbService, lineupEntry } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { aliasesIn } from '../identity/aliases-in';
import { applyApproved } from '../identity/apply-approved';
import { countOccurrences } from '../identity/count-occurrences';
import { ensureAliases } from '../identity/ensure-aliases';
import { loadDirectory } from '../identity/load-directory';
import { markShared } from '../identity/mark-shared';
import { RosterService } from '../lineup/service/roster.service.ts';
import { NicknameMaskService } from '../person/service/nickname-mask.service.ts';

import { entriesOf } from './entries-of';
import { markUndecidedTeams } from './mark-undecided-teams';

import type { LineupFactInterface } from '../message/interface/lineup-fact.interface.ts';

interface LiveLineup {
    readonly communityId: string;
    readonly sessionId: string;
    readonly lineup: LineupFactInterface;
    readonly senderName: string;
    readonly chatId?: number;
}

export const storeLineup = Effect.fn('Core.storeLineup')(function* ({
    communityId,
    sessionId,
    lineup: posted,
    senderName,
    chatId
}: LiveLineup) {
    const rosterService = yield* RosterService;

    const nicknameMaskService = yield* NicknameMaskService;

    const db = yield* DbService;
    const [lineup = posted] = yield* nicknameMaskService.maskLineups(communityId, [posted]);
    const known = yield* loadDirectory(communityId);

    yield* ensureAliases({ communityId, source: 'bot', aliases: aliasesIn([lineup], known, senderName) });
    const directory = yield* loadDirectory(communityId);
    const previous = yield* db.delete(lineupEntry).where(eq(lineupEntry.sessionId, sessionId)).returning();
    const manual = previous.filter(entry => entry.resolvedBy === 'manual');

    const entries = entriesOf(sessionId, lineup, directory, manual).map(entry =>
        entry.messageId === lineup.messageId ? Object.assign(entry, { chatId }) : entry
    );

    yield* db.insert(lineupEntry).values(entries);
    yield* countOccurrences(communityId);
    yield* markShared(communityId);
    yield* applyApproved(communityId);
    yield* markUndecidedTeams(communityId);
    yield* rosterService.alignGuests(communityId);
    yield* nicknameMaskService.scrubEntries(communityId);
    yield* rosterService.sync([sessionId]);
});
