export const countsOf = <Value>(values: readonly Value[]): (readonly [Value, number])[] => {
    const counts = new Map<Value, number>();

    for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }

    return [...counts].toSorted((left, right) => right[1] - left[1]);
};
