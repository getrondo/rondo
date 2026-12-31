import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

export const withSlot = (
    phone: typeof PhoneSchema.Type,
    field: FieldType,
    slot: (typeof PhoneSchema.Type)['fields'][0]
): typeof PhoneSchema.Type => ({
    ...phone,
    fields: field === 2 ? [phone.fields[0], slot] : [slot, phone.fields[1]]
});
