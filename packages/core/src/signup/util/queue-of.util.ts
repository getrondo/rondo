// In the order they get a free place
export const queueOf = <Entry extends { readonly status: string; readonly updatedAt: Date }>(roster: readonly Entry[]) =>
    roster.filter(entry => entry.status === 'waitlisted').toSorted((left, right) => left.updatedAt.getTime() - right.updatedAt.getTime());
