import { LocaleEnum } from '../enum/locale.enum.ts';

export const resolveLocale = (languageCode: string | null | undefined): LocaleEnum =>
    languageCode?.toLowerCase().startsWith('ru') === true ? LocaleEnum.RU : LocaleEnum.UK;
