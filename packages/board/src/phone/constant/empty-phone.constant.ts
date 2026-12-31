import { idle } from './idle.constant.ts';

import type { PhoneSchema } from '@rondo/contracts';

export const emptyPhone: typeof PhoneSchema.Type = {
    board: null,
    mark: null,
    pending: [],
    done: [],
    fields: [
        { clock: idle, pair: null },
        { clock: idle, pair: null }
    ]
};
