import { isDefined } from '@rnw-community/shared';

import type { SnapshotUsersSchema } from '@rondo/contracts';

type SnapshotUser = (typeof SnapshotUsersSchema.Type)[number];

export const mergeUsers = (users: readonly SnapshotUser[]): Map<number, SnapshotUser> => {
    const merged = new Map<number, SnapshotUser>();

    for (const user of users) {
        const known = merged.get(user.id);
        merged.set(
            user.id,
            isDefined(known)
                ? {
                      ...known,
                      first: known.first ?? user.first,
                      last: known.last ?? user.last,
                      username: known.username ?? user.username,
                      deleted: known.deleted || user.deleted,
                      member: known.member || user.member
                  }
                : user
        );
    }

    return merged;
};
