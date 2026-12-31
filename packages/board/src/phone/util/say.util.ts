import type { TapInterface } from '../interface/tap.interface.ts';
import type { EntryBodySchema, PhoneSchema } from '@rondo/contracts';

export const say = (
    phone: typeof PhoneSchema.Type,
    tap: TapInterface,
    bodies: readonly (typeof EntryBodySchema.Type)[]
): typeof PhoneSchema.Type => ({
    ...phone,
    pending: [...phone.pending, ...bodies.map(body => ({ id: tap.newId(), happenedAt: tap.now, body }))]
});
