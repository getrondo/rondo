import { EntryResolutionEnum } from '@rondo/db';
import * as Option from 'effect/Option';

import type { LineupMemberInterface } from '../../message/interface/lineup-member.interface.ts';
import type { DirectoryInterface } from '../interface/directory.interface.ts';
import type { ResolvedMemberInterface } from '../interface/resolved-member.interface.ts';

const byAccount = (
    directory: DirectoryInterface,
    tgUserId: bigint,
    resolvedBy: EntryResolutionEnum.ACCOUNT | EntryResolutionEnum.HANDLE
): Option.Option<ResolvedMemberInterface> =>
    Option.fromNullishOr(directory.personIdByAccount.get(tgUserId)).pipe(Option.map(personId => ({ personId, tgUserId, resolvedBy })));

export const resolveAccount = (
    member: LineupMemberInterface,
    authorId: number | undefined,
    directory: DirectoryInterface
): Option.Option<ResolvedMemberInterface> => {
    const userId = member.userId ?? (member.isSelf ? authorId : null);
    const handleOwner = directory.accountByHandle.get(member.handle?.toLowerCase() ?? '');

    return Option.fromNullishOr(userId).pipe(
        Option.flatMap(id => byAccount(directory, BigInt(id), EntryResolutionEnum.ACCOUNT)),
        Option.orElse(() =>
            Option.fromNullishOr(handleOwner).pipe(Option.flatMap(tgUserId => byAccount(directory, tgUserId, EntryResolutionEnum.HANDLE)))
        )
    );
};
