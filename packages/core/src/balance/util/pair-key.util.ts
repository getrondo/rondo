import type { PersonIdType } from '@rondo/contracts';
export const pairKey = (first: PersonIdType, second: PersonIdType): string =>
    first < second ? `${first}|${second}` : `${second}|${first}`;
