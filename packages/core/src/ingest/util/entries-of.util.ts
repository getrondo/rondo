import { isDefined } from '@rnw-community/shared';
import { EntryResolutionEnum } from '@rondo/db';
import * as Option from 'effect/Option';

import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';
import { resolveAccount } from '../../alias/util/resolve-account.util.ts';
import { resolveAlias } from '../../alias/util/resolve-alias.util.ts';
import { hostOf } from '../../message/util/host-of.util.ts';

import type { DirectoryInterface } from '../../alias/interface/directory.interface.ts';
import type { ResolvedMemberInterface } from '../../alias/interface/resolved-member.interface.ts';
import type { EntryRowType } from '../../lineup/type/entry-row.type.ts';
import type { LineupFactInterface } from '../../message/interface/lineup-fact.interface.ts';
import type { LineupMemberInterface } from '../../message/interface/lineup-member.interface.ts';
import type { PersonIdType, SessionIdType } from '@rondo/contracts';

type Player = Pick<ResolvedMemberInterface, 'personId' | 'aliasId'>;

const guestRows = (host: Player, count: number, raw?: string) =>
    Array.from({ length: count }, (_, index) => ({
        aliasId: host.aliasId,
        guestOfPersonId: host.personId,
        resolvedBy: EntryResolutionEnum.GUEST,
        isGuest: true,
        raw: index === 0 ? raw : null
    }));

const isPlayer = (row: EntryRowType, entry: EntryRowType): boolean => row.isGuest !== true && row.raw === entry.raw;
const isSamePlace = (row: EntryRowType, entry: EntryRowType): boolean =>
    row.teamOrdinal === entry.teamOrdinal && row.position === entry.position;

const applyManual = (rows: readonly EntryRowType[], manual: readonly EntryRowType[]): EntryRowType[] => {
    const overrides = new Map<EntryRowType, EntryRowType>();
    const place = (entry: EntryRowType, isTarget: (row: EntryRowType) => boolean): void => {
        const row = rows.find(candidate => isTarget(candidate) && !overrides.has(candidate));

        if (isDefined(row)) {
            overrides.set(row, entry);
        }
    };
    for (const entry of manual) {
        place(entry, row => row.isGuest !== true && isSamePlace(row, entry) && (row.raw === entry.raw || !isDefined(entry.raw)));
    }

    for (const entry of manual.filter(candidate => ![...overrides.values()].includes(candidate))) {
        place(entry, row => isPlayer(row, entry));
    }

    const resolved = rows.map(row => {
        const override = overrides.get(row);

        return isDefined(override) ? Object.assign(row, { personId: override.personId, resolvedBy: EntryResolutionEnum.MANUAL }) : row;
    });
    const matched = new Set(overrides.values());
    const players = new Set(resolved.map(({ personId }) => personId));
    const lastTeam = Math.max(...rows.map(({ teamOrdinal }) => teamOrdinal));
    const unmatched = manual.filter(entry => !matched.has(entry) && !(isDefined(entry.personId) && players.has(entry.personId)));

    for (const entry of unmatched) {
        const teamOrdinal = Math.min(entry.teamOrdinal, lastTeam);
        const position = 1 + Math.max(0, ...resolved.filter(row => row.teamOrdinal === teamOrdinal).map(row => row.position));
        resolved.push({ ...entry, teamOrdinal, position });
    }

    return resolved;
};

export const entriesOf = ({
    sessionId,
    lineup,
    directory,
    manual
}: {
    readonly sessionId: SessionIdType;
    readonly lineup: LineupFactInterface;
    readonly directory: DirectoryInterface;
    readonly manual: readonly EntryRowType[];
}): EntryRowType[] => {
    const members = lineup.teams.flatMap(team => team.members);
    const listedAlone = new Set(members.filter(({ guests }) => guests === 0).map(({ aliasNorm }) => aliasNorm));
    const placed = new Set<PersonIdType>();

    const resolve = (member: LineupMemberInterface): Option.Option<ResolvedMemberInterface> =>
        resolveAccount(member, lineup.authorId, directory).pipe(Option.orElse(() => resolveAlias(member.aliasNorm, directory)));

    const resolveHost = (host: string): Option.Option<ResolvedMemberInterface> =>
        hostOf(host, lineup).pipe(
            Option.flatMap(member => resolve(member)),
            Option.orElse(() => resolveAlias(normalizeAlias(host), directory))
        );

    const playerRow = (member: LineupMemberInterface, player: ResolvedMemberInterface) => {
        const isRepeated = isDefined(player.personId) && placed.has(player.personId);

        if (isDefined(player.personId)) {
            placed.add(player.personId);
        }

        return {
            ...player,
            ...(isRepeated ? { personId: null, resolvedBy: EntryResolutionEnum.GUEST } : {}),
            raw: member.raw,
            isGk: member.isGk,
            isNewcomer: member.isNewcomer
        };
    };

    const rowsOf = (member: LineupMemberInterface) => {
        const { guest } = member;

        if (isDefined(guest)) {
            const host = Option.fromNullishOr(guest.host).pipe(
                Option.flatMap(name => resolveHost(name)),
                Option.getOrElse((): Player => ({ personId: null }))
            );

            return guestRows(host, guest.count, member.raw);
        }

        return resolve(member).pipe(Option.toArray, items =>
            items.flatMap(player =>
                member.guests > 0 && listedAlone.has(member.aliasNorm)
                    ? guestRows(player, member.guests, member.raw)
                    : [playerRow(member, player), ...guestRows(player, member.guests)]
            )
        );
    };

    const rows = lineup.teams.flatMap(({ ordinal, members: teamMembers }) =>
        teamMembers
            .flatMap(member => rowsOf(member))
            .map((row, index): EntryRowType =>
                Object.assign(row, {
                    sessionId,
                    messageId: lineup.messageId,
                    teamOrdinal: ordinal,
                    position: index + 1
                })
            )
    );

    return applyManual(rows, manual);
};
