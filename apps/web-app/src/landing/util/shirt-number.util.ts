import { LocaleEnum } from '@rondo/contracts';

export const shirtNumber = (locale: LocaleEnum, number: number) => `${locale === LocaleEnum.UK ? '№' : '#'}${number}`;
