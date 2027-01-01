import { expect, it } from '@effect/vitest';
import {
    AliasKindEnum,
    AliasLinkMethodEnum,
    AliasLinkStatusEnum,
    AliasResolutionEnum,
    CancelReasonEnum,
    DrawRuleEnum,
    LocaleEnum,
    MembershipStatusEnum,
    SessionStatusEnum,
    SignupRoleEnum,
    SignupStatusEnum,
    SportEnum,
    VenueKindEnum,
    resolveLocale
} from '@rondo/contracts';
import * as Effect from 'effect/Effect';

it.effect('keeps the released order and spelling of every shared Postgres enum', () =>
    Effect.sync(() => {
        expect(Object.values(AliasKindEnum)).toStrictEqual(['nickname', 'first_name', 'full_name', 'placeholder', 'self']);
        expect(Object.values(AliasResolutionEnum)).toStrictEqual(['unresolved', 'suggested', 'confirmed', 'guest', 'ignored', 'vote']);
        expect(Object.values(AliasLinkMethodEnum)).toStrictEqual(['admin', 'owner_list']);
        expect(Object.values(AliasLinkStatusEnum)).toStrictEqual(['approved', 'rejected']);
        expect(Object.values(MembershipStatusEnum)).toStrictEqual(['active', 'left', 'removed']);
        expect(Object.values(SportEnum)).toStrictEqual([
            'football',
            'futsal',
            'basketball',
            'volleyball',
            'beach_volleyball',
            'table_tennis',
            'boxing',
            'other'
        ]);
        expect(Object.values(SessionStatusEnum)).toStrictEqual(['draft', 'open', 'full', 'locked', 'played', 'cancelled', 'moved']);
        expect(Object.values(CancelReasonEnum)).toStrictEqual(['weather', 'low_turnout', 'venue', 'holiday', 'organizer', 'other']);
        expect(Object.values(SignupRoleEnum)).toStrictEqual(['field', 'gk']);
        expect(Object.values(SignupStatusEnum)).toStrictEqual(['in', 'maybe', 'out', 'waitlisted', 'offered']);
        expect(Object.values(VenueKindEnum)).toStrictEqual(['training', 'league', 'tournament', 'social']);
        expect(Object.values(DrawRuleEnum)).toStrictEqual([
            'players_decide',
            'until_loss',
            'second_draw_leaves',
            'longest_leaves',
            'penalties',
            'both_leave'
        ]);
        expect(Object.values(LocaleEnum)).toStrictEqual(['uk', 'en', 'de']);
    })
);

it.effect('resolves language and regional variants for stored and launch language codes', () =>
    Effect.sync(() => {
        for (const [language, expected] of [
            ['RU-region', 'uk'],
            ['ru', 'uk'],
            ['uk', 'uk'],
            ['uk-UA', 'uk'],
            ['en-GB', 'en'],
            ['de-AT', 'de'],
            ['de', 'de'],
            ['fr', 'en'],
            ['', 'uk'],
            [null, 'uk'],
            [undefined, 'uk']
        ] as const) {
            expect(resolveLocale(language)).toBe(expected);
        }
    })
);
