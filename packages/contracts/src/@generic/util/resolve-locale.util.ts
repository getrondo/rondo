import { LocaleEnum } from '../enum/locale.enum.ts';

export const resolveLocale = (languageCode: string | null | undefined): LocaleEnum => {
    const code = languageCode?.trim().toLowerCase() ?? '';
    if (/^(?:uk|ru|$)/u.test(code)) {
        return LocaleEnum.UK;
    }

    return code.startsWith('de') ? LocaleEnum.DE : LocaleEnum.EN;
};
