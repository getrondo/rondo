import { isDefined } from '@rnw-community/shared';

export const makeCache = <Key, Value>(create: (key: Key) => Value): ((key: Key) => Value) => {
    const values = new Map<Key, Value>();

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
