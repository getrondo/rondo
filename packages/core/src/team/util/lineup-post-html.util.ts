import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { mentionHtml, escapeHtml } from '@rondo/telegram';

import { plainText } from '../../@generic/util/plain-text.util.ts';
import { lineupWords } from '../constant/lineup-words.constant.ts';

import { teamName } from './team-name.util.ts';

import type { PostMemberInterface } from '../interface/post-member.interface.ts';
import type { PostTeamInterface } from '../interface/post-team.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

interface LineupPost {
    readonly locale: `${LocaleEnum}`;
    readonly title: string;
    readonly teams: readonly PostTeamInterface[];
    readonly showHandles: boolean;
    readonly isUpdate: boolean;
}

const telegramLimit = 4096;

const shortName = 24;

const autoGuest = /\+\d+$/u;

const nameHtml = (member: PostMemberInterface, post: LineupPost, limit: number): string => {
    const name = member.name.length > limit ? `${member.name.slice(0, limit - 1)}…` : member.name;

    if (member.isGuest || !isDefined(member.tgUserId)) {
        return escapeHtml(name);
    }

    return post.showHandles && isNotEmptyString(member.username) ? `@${escapeHtml(member.username)}` : mentionHtml(member.tgUserId, name);
};

interface RenderOptions {
    readonly post: LineupPost;
    readonly limit: number;
}

const memberHtml = (member: PostMemberInterface, team: PostTeamInterface, { post, limit }: RenderOptions): string | null => {
    const host = team.members.find(entry => entry.personId === member.hostId);
    const gk = member.isGk ? ' 🧤' : '';

    if (member.isGuest && autoGuest.test(member.name)) {
        if (isDefined(host)) {
            return null;
        }

        const elsewhere = post.teams.flatMap(entry => entry.members).find(entry => entry.personId === member.hostId);

        return isDefined(elsewhere)
            ? `${lineupWords[post.locale].friend} ${escapeHtml(elsewhere.name)}${gk}`
            : `${lineupWords[post.locale].guest}${gk}`;
    }

    const guests = team.members.filter(entry => entry.isGuest && entry.hostId === member.personId && autoGuest.test(entry.name)).length;

    return `${nameHtml(member, post, limit)}${guests > 0 ? ` +${guests}` : ''}${gk}`;
};

const teamHtml = (team: PostTeamInterface, index: number, options: RenderOptions): string => {
    const { post } = options;
    const largest = Math.max(...post.teams.map(entry => entry.members.length));
    const missing = largest - team.members.length;
    const note = missing > 0 && post.teams.length > 2 ? ` (+${missing} ${lineupWords[post.locale].fromLosers})` : '';
    const names = team.members.flatMap(member => memberHtml(member, team, options) ?? []);

    return [`${team.badge} <b>${teamName(post.locale, team.badge, index)} · ${team.members.length}</b>${note}`, ...names].join('\n');
};

export const lineupPostHtml = (post: LineupPost): string => {
    const render = (limit: number) =>
        [
            ...(post.isUpdate ? [lineupWords[post.locale].updated] : []),
            `<b>${lineupWords[post.locale].title}: ${escapeHtml(post.title)}</b>`,
            '',
            post.teams.map((team, index) => teamHtml(team, index, { post, limit })).join('\n\n')
        ].join('\n');
    const full = render(Infinity);

    return plainText(full).length <= telegramLimit ? full : render(shortName);
};
