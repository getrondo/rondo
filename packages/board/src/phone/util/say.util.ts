import { EntryIdSchema, type EntryBodySchema, type PhoneSchema } from '@rondo/contracts';

import type { TapInterface } from '../interface/tap.interface.ts';

export const say = (
    phone: typeof PhoneSchema.Type,
    tap: TapInterface,
    bodies: readonly (typeof EntryBodySchema.Type)[]
): typeof PhoneSchema.Type => ({
    ...phone,
    pending: [...phone.pending, ...bodies.map(body => ({ id: EntryIdSchema.make(tap.newId()), happenedAt: tap.now, body }))]
});
