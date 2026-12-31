import { isDefined } from '@rnw-community/shared';

export const makeCache = <Value>(create: (key: string) => Value): ((key: string) => Value) => {
    const values = new Map<string, Value>();

    return key => {
        const known = values.get(key);

        if (isDefined(known)) {
            return known;
        }

        const created = create(key);
        values.set(key, created);

        return created;
    };
};
