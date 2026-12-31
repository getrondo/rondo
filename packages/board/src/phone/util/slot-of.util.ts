import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

export const slotOf = (phone: typeof PhoneSchema.Type, field: FieldType) => phone.fields[field === 2 ? 1 : 0];
