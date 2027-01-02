import { LocaleEnum } from '@rondo/contracts';
import { notFound } from 'next/navigation';

export function pageLocale(lang: string) {
    return [LocaleEnum.EN, LocaleEnum.DE].find(locale => locale.toString() === lang) ?? notFound();
}
