import { isDefined } from '@rnw-community/shared';
import { GameLinkSchema, MiniAppUserSchema, resolveLocale, LocaleEnum } from '@rondo/contracts';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { quietly } from './quietly.util.ts';

const launchKey = 'rondo-launch';
const decodeLocale = Schema.decodeUnknownOption(Schema.Enum(LocaleEnum));
const decodeUser = Schema.decodeUnknownOption(Schema.fromJsonString(MiniAppUserSchema));
const decodeLink = Schema.decodeUnknownOption(GameLinkSchema);
const decodeTheme = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ bg_color: Schema.String })));

interface Launch {
    readonly initData: string;
    readonly gameId: string;
    // Two accounts on one phone must not send each other's taps
    readonly userId: number;
    readonly locale: LocaleEnum;
    readonly isDark: boolean;
}

const isDarkColour = (hex: string): boolean => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16));

    return red * 0.299 + green * 0.587 + blue * 0.114 < 128;
};

// Telegram's own script would have to load from its server first, and the board must open on a bad network
export const readLaunch = (): Launch => {
    const fresh = window.location.hash.slice(1);
    const hash = fresh.includes('tgWebAppData')
        ? fresh
        : Option.getOrElse(
              quietly(() => window.sessionStorage.getItem(launchKey) ?? ''),
              () => ''
          );
    quietly(() => window.sessionStorage.setItem(launchKey, hash));
    const launch = new URLSearchParams(hash);
    const query = new URLSearchParams(window.location.search);
    const initData = launch.get('tgWebAppData') ?? '';
    const data = new URLSearchParams(initData);
    const direct = query.get('g');
    const link = decodeLink(isDefined(direct) ? { g: direct } : { startapp: data.get('start_param') ?? query.get('tgWebAppStartParam') });
    const user = decodeUser(data.get('user'));
    const requested = decodeLocale(query.get('locale'));
    const language = user.pipe(Option.map(({ language_code: code }) => code));
    const theme = decodeTheme(launch.get('tgWebAppThemeParams')).pipe(Option.map(({ bg_color: colour }) => isDarkColour(colour)));

    return {
        initData,
        gameId: Option.match(link, { onNone: () => '', onSome: value => ('g' in value ? value.g : value.startapp) }),
        userId: Option.match(user, { onNone: () => 0, onSome: ({ id }) => id }),
        locale: isDefined(direct) && Option.isSome(requested) ? requested.value : resolveLocale(Option.getOrNull(language)),
        isDark: Option.getOrElse(theme, () => window.matchMedia('(prefers-color-scheme: dark)').matches)
    };
};
