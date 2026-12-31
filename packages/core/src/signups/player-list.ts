import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { addMillis } from '../@generic/util/add-millis.util.ts';
import { formatSessionLabel } from '../@generic/util/format-session-label.util.ts';
import { CommunityService } from '../community/service/community.service.ts';
import { SquadService } from '../lineup/service/squad.service.ts';
import { ChangedLists } from '../post/constant/changed-lists.constant.ts';
import { gamePosts } from '../record/deliver-post';
import { SessionService } from '../session/service/session.service.ts';

import { listHeadline } from './list-headline';
import { markedNoShows } from './roster.service';
import { rosterOf, queueOf } from './signup.service';

const safeName = (name: string) => escapeHtml(name.replaceAll('@', '＠').replaceAll(/\s+/gu, ' ').trim());

export const renderList = Effect.fn('Core.renderList')(function* (sessionId: string, now: Date, closing?: 'cancelled') {
    const squadService = yield* SquadService;

    const communityService = yield* CommunityService;

    const sessionService = yield* SessionService;

    const found = yield* sessionService.get(sessionId);
    if (Option.isNone(found)) {
        return yield* ActionFailedError.make({ failure: { code: 'session_not_found' } });
    }
    const game = { ...found.value, status: closing ?? found.value.status };
    const { communityId } = game;
    const locale = yield* communityService.groupLocaleOf(communityId);
    const signed = yield* rosterOf(sessionId);
    const squad = yield* squadService.unsigned(sessionId);
    const absent = yield* markedNoShows(sessionId);
    const seated = [...signed.filter(entry => entry.status === 'in'), ...squad].filter(entry => !absent.has(entry.personId));
    const waiting = queueOf(signed);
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
