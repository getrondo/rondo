import { isNotEmptyString, isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { venue, requireStored, DbService, venueAlias, session, gamePost, GamePostKindEnum, VenueStatusEnum } from '@rondo/db';
import { eq, asc, and, sql, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { AuditService } from '../../audit/service/audit.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';

import type { VenuePatchInterface } from '../interface/venue-patch.interface.ts';
import type { LocatedVenueType } from '../type/located-venue.type.ts';
import type { VenueIdType, SessionIdType, CommunityIdType, PersonIdType, CommunitySettingsSchema } from '@rondo/contracts';

const tidyVenueName = (value: string): string => value.trim().replaceAll(/\s+/gu, ' ');

const normalizeVenueName = (value: string): string => tidyVenueName(value).toLowerCase();

const escapePattern = (value: string): string => value.replaceAll(/[\\^$.*+?()[\]{}|/]/gu, String.raw`\$&`);

const aliasPattern = (value: string): string =>
    String.raw`(?<![\p{L}\p{N}])${escapePattern(value).replaceAll(' ', String.raw`\s+`)}(?![\p{L}\p{N}])`;

export class VenueService extends Context.Service<VenueService>()('@rondo/core/VenueService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const gamePostService = yield* GamePostService;
        const auditService = yield* AuditService;

        const list = Effect.fn('VenueService.list')(function* (communityId: CommunityIdType) {
            return yield* db
                .select({
                    id: venue.id,
                    name: venue.name,
                    shortName: venue.shortName,
                    station: venue.station,
                    kind: venue.kind,
                    district: venue.district,
                    indoor: venue.indoor
                })
                .from(venue)
                .where(and(eq(venue.communityId, communityId), eq(venue.status, VenueStatusEnum.ACTIVE)))
                .orderBy(asc(venue.name));
        });

        const findByName = Effect.fn('VenueService.findByName')(function* (communityId: CommunityIdType, name: string) {
            const wanted = normalizeVenueName(name);
            const [row] = yield* db
                .selectDistinct({ id: venue.id, name: venue.name, status: venue.status })
                .from(venue)
                .leftJoin(venueAlias, eq(venueAlias.venueId, venue.id))
                .where(
                    and(
                        eq(venue.communityId, communityId),
                        sql`(lower(regexp_replace(trim(${venue.name}), '\\s+', ' ', 'g')) = ${wanted} or ${venueAlias.aliasNorm} = ${wanted})`
                    )
                );

            return row ?? null;
        });

        const withKnown = Effect.fn('VenueService.withKnown')(function* (
            communityId: CommunityIdType,
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
        ) {
            const rows = yield* db
                .select({ id: venue.id, name: venue.name, kind: venue.kind, alias: venueAlias.aliasNorm })
                .from(venue)
                .leftJoin(venueAlias, eq(venueAlias.venueId, venue.id))
                .where(and(eq(venue.communityId, communityId), eq(venue.status, VenueStatusEnum.ACTIVE)));
            const known = [...new Map(rows.map(row => [row.id, row])).values()].map(({ id, name, kind }) => ({
                key: id,
                name,
                kind,
                patterns: [name, ...rows.flatMap(row => (row.id === id && isNotEmptyString(row.alias) ? [row.alias] : []))].map(entry =>
                    aliasPattern(normalizeVenueName(entry))
                )
            }));

            return { ...config, venues: [...config.venues, ...known] } satisfies typeof CommunitySettingsSchema.fields.ingest.schema.Type;
        });

        const attach = Effect.fn('VenueService.attach')(function* (
            communityId: CommunityIdType,
            sessionId: SessionIdType,
            venueId: VenueIdType
        ) {
            yield* db.transaction(() =>
                Effect.gen(function* () {
                    const attached = yield* db
                        .update(session)
                        .set({ venueId })
                        .where(and(eq(session.id, sessionId), eq(session.communityId, communityId), isNull(session.venueId)))
                        .returning({ id: session.id });
                    if (isNotEmptyArray(attached)) {
                        yield* gamePostService.markStale(sessionId, GamePostKindEnum.LIST);
                    }
                })
            );
        });

        const create = Effect.fn('VenueService.create')(function* (
            input: {
                readonly communityId: CommunityIdType;
                readonly name: string;
                readonly actorPersonId: PersonIdType | null;
                readonly sessionId?: SessionIdType | null | undefined;
            } & LocatedVenueType
        ) {
            const { communityId, actorPersonId, name, sessionId, ...details } = input;

            const known = yield* findByName(communityId, name);

            if (isDefined(known) || !isNotEmptyString(tidyVenueName(name))) {
                return yield* ActionFailedError.make({ failure: { code: 'venue_exists' } });
            }

            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    const [created] = yield* db
                        .insert(venue)
                        .values({ communityId, name: tidyVenueName(name), ...details })
                        .returning({ id: venue.id });
                    const venueId = yield* requireStored(created?.id);

                    if (isNotEmptyString(sessionId)) {
                        yield* attach(communityId, sessionId, venueId);
                    }

                    yield* auditService.record({
                        communityId,
                        actorPersonId,
                        action: 'venue.create',
                        entityType: 'venue',
                        entityId: venueId,
                        diff: { name, ...details }
                    });

                    return venueId;
                })
            );
        });

        const require = Effect.fn('VenueService.require')(function* (
            communityId: CommunityIdType,
            venueId: VenueIdType,
            mustBeActive = false
        ) {
            const [row] = yield* db
                .select({ id: venue.id, status: venue.status })
                .from(venue)
                .where(and(eq(venue.id, venueId), eq(venue.communityId, communityId)));

            if (!isDefined(row)) {
                return yield* ActionFailedError.make({ failure: { code: 'venue_not_found' } });
            }
            if (mustBeActive && row.status !== VenueStatusEnum.ACTIVE) {
                return yield* ActionFailedError.make({ failure: { code: 'venue_unused' } });
            }

            return row;
        });

        const update = Effect.fn('VenueService.update')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly venueId: VenueIdType;
            readonly patch: VenuePatchInterface;
            readonly actorPersonId: PersonIdType | null;
        }) {
            const { alias, active, ...columns } = input.patch;
            const [before] = yield* db
                .select()
                .from(venue)
                .where(and(eq(venue.id, input.venueId), eq(venue.communityId, input.communityId)));

            if (!isDefined(before)) {
                return yield* ActionFailedError.make({ failure: { code: 'venue_not_found' } });
            }

            for (const name of [columns.name, alias].filter(entry => isNotEmptyString(entry))) {
                const taken = yield* findByName(input.communityId, name);

                if (isDefined(taken) && taken.id !== before.id) {
                    return yield* ActionFailedError.make({ failure: { code: 'venue_exists' } });
                }
            }

            const aliases = [...(isNotEmptyString(columns.name) ? [before.name] : []), ...(isNotEmptyString(alias) ? [alias] : [])]
                .map(entry => normalizeVenueName(entry))
                .filter(entry => isNotEmptyString(entry));
            const status = isDefined(active) ? { status: active ? VenueStatusEnum.ACTIVE : VenueStatusEnum.INACTIVE } : {};
            const name = tidyVenueName(columns.name ?? before.name);

            if (!isNotEmptyString(name)) {
                return yield* ActionFailedError.make({ failure: { code: 'name_empty' } });
            }

            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    if (isNotEmptyArray(aliases)) {
                        yield* db
                            .insert(venueAlias)
                            .values(aliases.map(aliasNorm => ({ venueId: before.id, aliasNorm })))
                            .onConflictDoNothing();
                    }

                    yield* db
                        .update(venue)
                        .set({ ...columns, name, ...status })
                        .where(eq(venue.id, before.id));
                    if (name !== before.name) {
                        yield* gamePostService.markStale(
                            sql`${gamePost.sessionId} in (select id from scheduling.session where venue_id = ${before.id}::uuid)`,
                            GamePostKindEnum.LIST
                        );
                    }
                    yield* auditService.record({
                        communityId: input.communityId,
                        actorPersonId: input.actorPersonId,
                        action: 'venue.update',
                        entityType: 'venue',
                        entityId: before.id,
                        diff: { before: { name: before.name, address: before.address, status: before.status }, patch: input.patch }
                    });
                })
            );
        });

        const learnPin = Effect.fn('VenueService.learnPin')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly actorPersonId: PersonIdType;
            readonly title: string;
            readonly address: string;
            readonly lat: number;
            readonly lng: number;
        }) {
            const { communityId, actorPersonId, title, address, lat, lng } = input;

            const known = yield* findByName(communityId, title);

            if (!isDefined(known)) {
                return yield* create({ communityId, actorPersonId, name: title, address, lat, lng });
            }
            yield* db
                .update(venue)
                .set({
                    address: sql`coalesce(${venue.address}, ${address})`,
                    lat: sql`coalesce(${venue.lat}, ${lat}::double precision)`,
                    lng: sql`coalesce(${venue.lng}, ${lng}::double precision)`
                })
                .where(eq(venue.id, known.id));

            return known.id;
        });

        const placeOfName = Effect.fn('VenueService.placeOfName')(function* (
            communityId: CommunityIdType,
            name: string,
            actorPersonId: PersonIdType | null
        ) {
            const known = yield* findByName(communityId, name);

            if (isDefined(known)) {
                if (known.status !== VenueStatusEnum.ACTIVE) {
                    yield* update({
                        communityId,
                        venueId: known.id,
                        patch: { active: true },
                        actorPersonId
                    });
                }

                return known.id;
            }

            return yield* create({ communityId, name, actorPersonId });
        });

        return { placeOfName, list, findByName, withKnown, attach, create, require, update, learnPin };
    })
}) {
    static readonly layer = Layer.effect(VenueService, VenueService.make);
}
