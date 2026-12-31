import type { TapInterface } from '../interface/tap.interface.ts';
import type { BoardViewSchema, PhoneSchema } from '@rondo/contracts';

export type FieldActionType = (
    phone: typeof PhoneSchema.Type,
    board: typeof BoardViewSchema.Type,
    tap: TapInterface
) => typeof PhoneSchema.Type;
