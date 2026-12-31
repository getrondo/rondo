export const cumulative = (flags: readonly boolean[]): number[] => {
    const totals = [0];

    for (const flag of flags) {
        totals.push((totals.at(-1) ?? 0) + Number(flag));
    }

    return totals;
};
