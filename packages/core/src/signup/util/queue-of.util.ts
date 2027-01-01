import { SignupStatusEnum } from '@rondo/contracts';

// In the order they get a free place
export const queueOf = <Entry extends { readonly status: SignupStatusEnum; readonly updatedAt: Date }>(roster: readonly Entry[]) =>
    roster
        .filter(entry => entry.status === SignupStatusEnum.WAITLISTED)
        .toSorted((left, right) => left.updatedAt.getTime() - right.updatedAt.getTime());
