import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram/format/html';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { groupLocaleOf } from '../community/community.repository';
import { ActionFailedError } from '../error/action-failed.error';
import { formatSessionLabel } from '../i18n/messages';
import { gamePosts } from '../record/deliver-post';
import { ChangedLists } from '../record/mark-post-stale';
import { getSession } from '../sessions/session.service';
import { unsignedSquad } from '../teams/team-inputs';
import { addMillis } from '../utils/add-millis.util';

import { listHeadline } from './list-headline';
import { markedNoShows } from './roster.service';
import { rosterOf } from './signup.service';

const safeName = (name: string) => escapeHtml(name.replaceAll('@', '＠').replaceAll(/\s+/gu, ' ').trim());

export const renderList = Effect.fn('Core.renderList')(function* (sessionId: string, now: Date) {
    const found = yield* getSession(sessionId);
    if (Option.isNone(found)) {
        return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
    }
    const game = found.value;
    const { communityId } = game;
    const locale = yield* groupLocaleOf(communityId);
    const signed = yield* rosterOf(sessionId);
    const squad = yield* unsignedSquad(sessionId);
    const absent = yield* markedNoShows(sessionId);
    const seated = [...signed.filter(entry => entry.status === 'in'), ...squad].filter(entry => !absent.has(entry.personId));
    const waiting = signed
        .filter(entry => entry.status === 'waitlisted')
        .toSorted((left, right) => left.updatedAt.getTime() - right.updatedAt.getTime());
    const taken = seated.filter(entry => entry.role === 'field').length;
    const headline = listHeadline(locale, game, taken, now);
    const nameOf = (entry: (typeof seated)[number]) => {
        const name = safeName(entry.displayName);
        const host = 'hostName' in entry && isDefined(entry.hostName) ? safeName(entry.hostName) : null;
        const suffix = / (\+\d+)$/u.exec(name)?.[1];

        return isDefined(host) ? `${host} ${suffix ?? `+ ${name}`}` : name;
    };
    const closed = game.status === 'cancelled' || game.status === 'moved';
    const title = isDefined(headline) ? [`<b>${headline}</b>`] : [];
    const isRecruiting = !closed && isDefined(headline);
    const limit = isDefined(game.capacityMax) ? ` ${locale === 'uk' ? 'з' : 'из'} ${game.capacityMax}` : '';
    const count = isRecruiting
        ? `${locale === 'uk' ? 'Хто грає' : 'Кто играет'} · ${taken}${limit}`
        : `<b>${locale === 'uk' ? 'Склад' : 'Состав'} · ${seated.length}</b>`;
    const field = seated.filter(entry => entry.role === 'field');
    const keepers = seated.filter(entry => entry.role === 'gk');
    const names = [
        ...(isNotEmptyArray(field) ? [field.map(nameOf).join(', ')] : []),
        ...(isNotEmptyArray(keepers) ? [`🧤 ${keepers.map(nameOf).join(', ')}`] : [])
    ];
    const players = [
        [...title, count],
        ...(isNotEmptyArray(names) ? [names] : []),
        ...(isRecruiting && isNotEmptyArray(waiting)
            ? [[`⏳ ${locale === 'uk' ? 'Черга' : 'Очередь'}: ${waiting.map(nameOf).join(', ')}`]]
            : [])
    ];
    const parts = [
        ...(closed ? [title] : players),
        // Telegram never changes the text of a poll, so after a move only this line is right
        [safeName(formatSessionLabel(locale, game))]
    ];
    const html = parts.map(lines => `<p>${lines.join('<br>')}</p>`).join('');

    return { communityId, content: { html, keyboard: [] }, refreshAt: isRecruiting ? game.startsAt : null };
});

export const playerList = gamePosts('list', renderList);

export const collectListUpdates = <Value, Failure, Requirements>(effect: Effect.Effect<Value, Failure, Requirements>) =>
    Effect.gen(function* () {
        const lists = new Set<string>();
        const value = yield* effect.pipe(Effect.provideService(ChangedLists, lists));

        return { value, lists };
    });

export const refreshLists = Effect.fn('Core.refreshLists')(function* (lists: ReadonlySet<string>) {
    // Runs after the answer to Telegram and has to end before the request does
    const now = yield* DateTime.nowAsDate;
    for (const sessionId of lists) {
        yield* playerList
            .refreshPost(sessionId, addMillis(now, 35_000))
            .pipe(Effect.catchCause(() => Effect.logWarning('[list] edit deferred')));
    }
});
