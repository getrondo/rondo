import { describe, expect, it } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { LocaleEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';

import { defaultGuestPatterns } from '../../src/message/constant/default-guest-patterns.constant.ts';
import { compilePatterns } from '../../src/message/util/compile-patterns.util.ts';
import { extractLineup } from '../../src/message/util/extract-lineup.util.ts';
import { makeVenueMatcher } from '../../src/message/util/make-venue-matcher.util.ts';
import { toMember } from '../../src/message/util/to-member.util.ts';
import { lineupDiff } from '../../src/team/util/lineup-diff.util.ts';
import { lineupPostHtml } from '../../src/team/util/lineup-post-html.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';

import type { PostMemberInterface } from '../../src/team/interface/post-member.interface.ts';
import type { PostTeamInterface } from '../../src/team/interface/post-team.interface.ts';

const member = (personId: string, extra: Partial<PostMemberInterface> = {}): PostMemberInterface => ({
    personId: testId.person(personId),
    name: personId,
    tgUserId: null,
    username: null,
    isGk: false,
    isGuest: false,
    hostId: null,
    ...extra
});

const teams: [PostTeamInterface, PostTeamInterface, PostTeamInterface] = [
    {
        badge: '🔴',
        members: [
            member('Andriy', { tgUserId: 501n, username: 'andriy_k' }),
            member('Andriy +1', { isGuest: true, hostId: testId.person('Andriy') }),
            member('Andriy +2', { isGuest: true, hostId: testId.person('Andriy') }),
            member('Bohdan', { isGk: true, tgUserId: 502n })
        ]
    },
    {
        badge: '🔵',
        members: [
            member('Vasyl & <Co>', { tgUserId: 503n }),
            member('Hryhoriy'),
            member('Andriy +3', { isGuest: true, hostId: testId.person('Andriy') }),
            member('Dmytro')
        ]
    },
    { badge: '🟢', members: [member('Ivan'), member('Oleh'), member('Petro'), member('Friend Mark', { isGuest: true, hostId: null })] }
];

const entities: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };
const unescape = (html: string): string => html.replaceAll(/&(?:amp|lt|gt|quot);/gu, entity => entities[entity] ?? entity);

const forwardOf = (html: string) => {
    const mentions: { offset: number; text: string; userId: number }[] = [];
    const parts = html.split(/(<a href="tg:\/\/user\?id=\d+">[^<]*<\/a>)/u);
    let text = '';

    for (const part of parts) {
        const link = /^<a href="tg:\/\/user\?id=(?<id>\d+)">(?<name>[^<]*)<\/a>$/u.exec(part);
        const name = unescape(link?.groups?.name ?? '');

        if (isDefined(link)) {
            mentions.push({ offset: text.length, text: name, userId: Number(link.groups?.id) });
            text = `${text}${name}`;
        } else {
            text = `${text}${unescape(part.split(/<[^<>]*>/u).join(''))}`;
        }
    }

    return { text, mentions };
};

describe('the posted line-up', () => {
    const post = { locale: LocaleEnum.UK, title: 'Пт 27.11 19:00 · North Arena', teams, showHandles: false, isUpdate: false };

    it('lists badges, mentions linked players, groups guests with the host and notes the short team', () => {
        expect(lineupPostHtml(post)).toBe(
            [
                '<b>Склади: Пт 27.11 19:00 · North Arena</b>',
                '',
                '🔴 <b>Червоні · 4</b>',
                '<a href="tg://user?id=501">Andriy</a> +2',
                '<a href="tg://user?id=502">Bohdan</a> 🧤',
                '',
                '🔵 <b>Сині · 4</b>',
                '<a href="tg://user?id=503">Vasyl &amp; &lt;Co&gt;</a>',
                'Hryhoriy',
                'друг Andriy',
                'Dmytro',
                '',
                '🟢 <b>Зелені · 4</b>',
                'Ivan',
                'Oleh',
                'Petro',
                'Friend Mark'
            ].join('\n')
        );
        expect(lineupPostHtml({ ...post, showHandles: true, isUpdate: true, locale: LocaleEnum.EN })).toContain('Updated teams\n<b>Teams:');
        expect(lineupPostHtml({ ...post, showHandles: true, isUpdate: true, locale: LocaleEnum.EN })).toContain('🔴 <b>Red · 4</b>');
        expect(lineupPostHtml({ ...post, showHandles: true })).toContain('\n@andriy_k +2\n');
        const [firstTeam, secondTeam] = teams;
        const short = {
            ...post,
            teams: [firstTeam, { badge: '🔵', members: [member('A'), member('B'), member('C')] }]
        };
        const three = {
            ...post,
            teams: [firstTeam, secondTeam, { badge: '🟢', members: [member('A'), member('B'), member('C')] }]
        };
        expect(lineupPostHtml(short)).toContain('🔵 <b>Сині · 3</b>\nA\nB\nC');
        expect(lineupPostHtml(short)).not.toContain('програла');
        expect(lineupPostHtml(three)).toContain('🟢 <b>Зелені · 3</b> (+1 з команди, що програла)\nA\nB\nC');
        expect(lineupPostHtml({ ...three, locale: LocaleEnum.EN })).toContain('🟢 <b>Green · 3</b> (+1 from the losing team)');
    });

    it('stays under the Telegram limit by shortening long names', () => {
        const long = [0, 1, 2, 3].map(team => ({
            badge: '🔴',
            members: Array.from({ length: 10 }, (_, index) => member(`${'Very long name '.repeat(8)}${team}-${index}`))
        }));
        const html = lineupPostHtml({ ...post, teams: long });

        expect(html.length).toBeLessThan(4096);
        expect(html).toContain('…');
    });

    it('keeps generic guest labels separate from named hosts', () => {
        const context = { selfAliases: new Set<string>(), guestPatterns: compilePatterns(defaultGuestPatterns), mentions: [] };
        for (const label of ['guest player', 'Guest 2']) {
            expect(toMember(label, context)?.guest).toEqual({ count: 1, host: undefined });
        }
        expect(toMember('Guest Ada', context)?.guest).toEqual({ count: 1, host: 'Ada' });
    });
    it('reads English and German team posts and guest labels back in', () => {
        const config = seedConfig('languages');
        for (const [locale, title] of [
            [LocaleEnum.UK, 'Пт 27.11 19:00'],
            [LocaleEnum.EN, 'Fri 27 Nov 19:00'],
            [LocaleEnum.DE, 'Fr 27.11. 19:00']
        ] as const) {
            const { text, mentions } = forwardOf(lineupPostHtml({ ...post, locale, title, isUpdate: true }));
            const fact = extractLineup(
                { id: 1, kind: 'message', sentAt: new Date('2026-11-26T12:00:00Z'), authorId: 1, text, mentions, media: [] },
                config,
                makeVenueMatcher(config)
            );
            expect(fact?.localDate).toBe('2026-11-27');
            expect(fact?.localTime).toBe('19:00');
            expect(fact?.teams.map(team => team.emoji)).toEqual(['🔴', '🔵', '🟢']);
            expect(fact?.teams[1]?.members[2]?.guest).toEqual({ host: 'Andriy', count: 1 });
            expect(fact?.teams[2]?.members[3]?.guest).toEqual({ host: 'Mark', count: 1 });
        }
    });
    it('reads back through our own squad importer as the same teams and guests, forwarded or not', () => {
        const { text, mentions } = forwardOf(lineupPostHtml(post));
        const config = seedConfig('round-trip');
        const fact = extractLineup(
            {
                id: 1,
                kind: 'message',
                sentAt: new Date('2026-11-27T12:00:00Z'),
                authorId: 1,
                text,
                mentions,
                forwardedFrom: 'Rondo',
                media: []
            },
            config,
            makeVenueMatcher(config)
        );

        expect(fact?.localDate).toBe('2026-11-27');
        expect(fact?.teams.map(team => team.emoji)).toEqual(['🔴', '🔵', '🟢']);
        expect(fact?.teams.map(team => team.members.map(entry => entry.alias))).toEqual([
            ['Andriy', 'Bohdan'],
            ['Vasyl & <Co>', 'Hryhoriy', 'друг Andriy', 'Dmytro'],
            ['Ivan', 'Oleh', 'Petro', 'Friend Mark']
        ]);
        expect(fact?.teams[0]?.members.map(entry => [entry.guests, entry.userId, entry.isGk])).toEqual([
            [2, 501, false],
            [0, 502, true]
        ]);
        expect(fact?.teams[1]?.members[2]?.guest).toEqual({ host: 'Andriy', count: 1 });
    });

    it('shows what changed between two line-ups', () => {
        const before = [
            { personId: testId.person('a'), name: 'A', badge: '🔴', team: 1 },
            { personId: testId.person('b'), name: 'B', badge: '🔵', team: 2 },
            { personId: testId.person('c'), name: 'C', badge: '🔵', team: 2 }
        ];
        const after = [
            { personId: testId.person('a'), name: 'A', badge: '🔵', team: 2 },
            { personId: testId.person('b'), name: 'B', badge: '🔵', team: 2 },
            { personId: testId.person('d'), name: 'D', badge: '🔴', team: 1 }
        ];

        expect(lineupDiff(before, after, LocaleEnum.UK)).toEqual(['A → 🔵 Сині', '+ D → 🔴 Червоні', '− C']);
        expect(lineupDiff(before, after, LocaleEnum.EN)).toEqual(['A → 🔵 Blue', '+ D → 🔴 Red', '− C']);
    });
});
