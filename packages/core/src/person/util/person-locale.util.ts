import { resolveLocale } from '@rondo/contracts';

export const personLocale = (preferredLocale: string | null | undefined, languageCode: string | null | undefined) =>
    resolveLocale(preferredLocale ?? languageCode);
