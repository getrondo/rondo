import { isDefined } from '@rnw-community/shared';
import { GameLinkSchema, MiniAppUserSchema, resolveLocale, type LocaleEnum } from '@rondo/contracts';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { quietly } from './utils/quietly.util';

declare global {
    interface Window {
        readonly TelegramWebviewProxy?: { readonly postEvent: (name: string, data: string) => void };
    }
}

const launchKey = 'rondo-launch';
const decodeUser = Schema.decodeUnknownOption(Schema.fromJsonString(MiniAppUserSchema));
const decodeLink = Schema.decodeUnknownOption(GameLinkSchema);
const decodeTheme = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ bg_color: Schema.String })));

export interface Launch {
    readonly initData: string;
    readonly gameId: string;
    // Two accounts on one phone must not send each other's taps
    readonly userId: number;
    readonly locale: `${LocaleEnum}`;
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
    const language = user.pipe(Option.map(({ language_code: code }) => code));
    const theme = decodeTheme(launch.get('tgWebAppThemeParams')).pipe(Option.map(({ bg_color: colour }) => isDarkColour(colour)));

    return {
        initData,
        gameId: Option.match(link, { onNone: () => '', onSome: value => ('g' in value ? value.g : value.startapp) }),
        userId: Option.match(user, { onNone: () => 0, onSome: ({ id }) => id }),
        locale: resolveLocale(Option.getOrNull(language)),
        isDark: Option.getOrElse(theme, () => window.matchMedia('(prefers-color-scheme: dark)').matches)
    };
};

const tell = (name: string, data: Readonly<Record<string, unknown>> = {}) => {
    if (isDefined(window.TelegramWebviewProxy)) {
        window.TelegramWebviewProxy.postEvent(name, JSON.stringify(data));
    } else if (window.parent !== window) {
        window.parent.postMessage(JSON.stringify({ eventType: name, eventData: data }), 'https://web.telegram.org');
    }
};

export const openFully = (colour: string) => {
    tell('web_app_ready');
    tell('web_app_expand');
    tell('web_app_set_header_color', { color: colour });
    tell('web_app_set_background_color', { color: colour });
    tell('web_app_set_bottom_bar_color', { color: colour });
    // A swipe down on a goal button must not close the board
    tell('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
};

export const closeBoard = () => tell('web_app_close');

export const feel = (kind: 'goal' | 'signal' | 'light') => {
    tell(
        'web_app_trigger_haptic_feedback',
        kind === 'signal'
            ? { type: 'notification', notification_type: 'warning' }
            : { type: 'impact', impact_style: kind === 'goal' ? 'heavy' : 'light' }
    );
};
