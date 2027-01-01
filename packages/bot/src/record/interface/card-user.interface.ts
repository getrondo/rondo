import type { PersonIdType, LocaleEnum } from '@rondo/contracts';

export interface CardUserInterface {
    readonly locale: `${LocaleEnum}`;
    readonly personId: PersonIdType;
}
