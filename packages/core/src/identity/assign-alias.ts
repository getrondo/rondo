import { isDefined } from '@rnw-community/shared';
import { DbService, lineupEntry, person, personAlias } from '@rondo/db';
import { and, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { RosterService } from '../lineup/service/roster.service.ts';
import { PersonService } from '../person/service/person.service.ts';

import type { AliasType } from '../person/type/alias.type.ts';

interface AliasAssignment {
    readonly alias: AliasType;
    readonly personId: string | null;
    readonly resolution: AliasType['resolution'];
    readonly resolvedBy: 'alias' | 'vote' | 'guest';
}

export const assignAlias = Effect.fn('Core.assignAlias')(function* ({ alias, personId, resolution, resolvedBy }: AliasAssignment) {
    const rosterService = yield* RosterService;

    const personService = yield* PersonService;

    const db = yield* DbService;
    const placed = [
        ...(alias.kind === 'placeholder' ? [] : [isNotNull(lineupEntry.personId)]),
        ...(resolvedBy === 'vote' ? [ne(lineupEntry.resolvedBy, 'alias'), isNull(lineupEntry.chatId)] : [])
    ];

    const former = yield* db.selectDistinct({ personId: lineupEntry.personId }).from(lineupEntry).where(eq(lineupEntry.aliasId, alias.id));
    const formerPersonIds = [alias.personId, ...former.map(entry => entry.personId)];

    yield* db.update(personAlias).set({ personId, resolution }).where(eq(personAlias.id, alias.id));
    const entries = yield* db
        .update(lineupEntry)
        .set({ personId, resolvedBy })
        .where(and(eq(lineupEntry.aliasId, alias.id), eq(lineupEntry.isGuest, false), ne(lineupEntry.resolvedBy, 'manual'), ...placed))
        .returning({ sessionId: lineupEntry.sessionId });
    yield* rosterService.alignGuests(alias.communityId);
    yield* rosterService.sync([...new Set(entries.map(entry => entry.sessionId))]);
    yield* personService.refreshNames([...formerPersonIds, personId].filter(id => isDefined(id)));
});

export const guestPersonOf = Effect.fn('Core.guestPersonOf')(function* (alias: AliasType) {
    const db = yield* DbService;

    if (isDefined(alias.guestPersonId)) {
        return alias.guestPersonId;
    }

    const [created] = yield* db.insert(person).values({ displayName: alias.alias, source: 'import' }).returning({ id: person.id });
    const guestPersonId = created?.id ?? '';
    yield* db.update(personAlias).set({ guestPersonId }).where(eq(personAlias.id, alias.id));

    return guestPersonId;
});
