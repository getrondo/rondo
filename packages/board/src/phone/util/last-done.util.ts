import type { FieldType } from '../../game/type/field.type.ts';
import type { PhoneSchema } from '@rondo/contracts';

type Done = (typeof PhoneSchema.Type)['done'][number];

export const lastDone = ({ done }: typeof PhoneSchema.Type, field: FieldType): Done | undefined =>
    done.findLast(entry => entry.field === field);
