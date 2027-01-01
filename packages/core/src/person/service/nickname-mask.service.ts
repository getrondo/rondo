import { isEmptyArray, isDefined } from '@rnw-community/shared';
import { personAlias, DbService } from '@rondo/db';
import { eq, and, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { hostOf } from '../../message/util/host-of.util.ts';
import { erasedName } from '../constant/erased-name.constant.ts';
import { keyPrefix } from '../constant/key-prefix.constant.ts';
import { erasedKey } from '../util/erased-key.util.ts';
import { isErasedKey } from '../util/is-erased-key.util.ts';

import type { LineupFactInterface } from '../../message/interface/lineup-fact.interface.ts';
import type { LineupMemberInterface } from '../../message/interface/lineup-member.interface.ts';
import type { CommunityIdType } from '@rondo/contracts';

const maskMember = (
    member: LineupMemberInterface,
    lineup: LineupFactInterface,
    keyOf: (aliasNorm: string) => Option.Option<string>
): LineupMemberInterface => {
    const { guest } = member;

    if (isDefined(guest)) {
        return Option.fromNullishOr(guest.host).pipe(
            Option.flatMap(host =>
                keyOf(Option.match(hostOf(host, lineup), { onNone: () => normalizeAlias(host), onSome: ({ aliasNorm }) => aliasNorm }))
            ),
            Option.match({ onNone: () => member, onSome: key => ({ ...member, raw: key, guest: { ...guest, host: key } }) })
        );
    }

    return Option.match(keyOf(member.aliasNorm), {
        onNone: () => member,
        onSome: key => ({ ...member, raw: key, alias: erasedName, aliasNorm: key })
    });
};

export class NicknameMaskService extends Context.Service<NicknameMaskService>()('@rondo/core/NicknameMaskService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const load = Effect.fn('NicknameMaskService.load')(function* (communityId: CommunityIdType) {
            const stored = yield* db
                .select({ key: personAlias.aliasNorm })
                .from(personAlias)
                .where(and(eq(personAlias.communityId, communityId), isErasedKey(personAlias.aliasNorm)));
            const keys = new Set(stored.map(({ key }) => key));

            return (aliasNorm: string): Option.Option<string> =>
                isEmptyArray(stored)
                    ? Option.none()
                    : Option.some(erasedKey(communityId, aliasNorm)).pipe(Option.filter(key => keys.has(key)));
        });

        const maskLineups = Effect.fn('NicknameMaskService.maskLineups')(function* (
            communityId: CommunityIdType,
            lineups: readonly LineupFactInterface[]
        ) {
            const keyOf = yield* load(communityId);

            return lineups.map(lineup => ({
                ...lineup,
                teams: lineup.teams.map(team => ({ ...team, members: team.members.map(member => maskMember(member, lineup, keyOf)) }))
            }));
        });

        const scrubEntries = Effect.fn('NicknameMaskService.scrubEntries')(function* (communityId: CommunityIdType) {
            yield* db.execute(sql`
        update play.lineup_entry entry set raw = null from scheduling.session game, identity.person erased
        where game.id = entry.session_id and game.community_id = ${communityId}::uuid and erased.anonymized_at is not null
            and erased.id in (entry.person_id, entry.guest_of_person_id) and entry.raw not like ${`${keyPrefix}%`}
    `);
        });

        return { load, maskLineups, scrubEntries };
    })
}) {
    static readonly layer = Layer.effect(NicknameMaskService, NicknameMaskService.make);
}
