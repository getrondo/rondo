import type { PhoneSchema } from '@rondo/contracts';

export type ClockType = (typeof PhoneSchema.Type)['fields'][number]['clock'];
