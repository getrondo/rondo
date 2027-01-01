import type { PersonIdType } from '@rondo/contracts';
export const toggle = (values: readonly PersonIdType[], value: PersonIdType): PersonIdType[] =>
    values.includes(value) ? values.filter(entry => entry !== value) : [...values, value];
