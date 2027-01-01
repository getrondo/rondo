import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, SessionStatusEnum } from '@rondo/contracts';
import { GamePostKindEnum } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { formatSessionLabel } from '../../@generic/util/format-session-label.util.ts';
import { PostDeliveryService } from '../../chat/service/post-delivery.service.ts';
import { CommunityService } from '../../community/service/community.service.ts';
import { GamePostService } from '../../post/service/game-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { listHeadline } from '../util/list-headline.util.ts';
import { signupCounts } from '../util/signup-counts.util.ts';

import { SeatService } from './seat.service.ts';
import { SignupService } from './signup.service.ts';
import { VoteService } from './vote.service.ts';

const safeName = (name: string) => escapeHtml(name.replaceAll('@', '＠').replaceAll(/\s+/gu, ' ').trim());

export class PlayerListService extends Context.Service<PlayerListService>()('@rondo/core/PlayerListService', {
    make: Effect.gen(function* () {
        const votes = yield* VoteService;
        const gamePostService = yield* GamePostService;
        const seatService = yield* SeatService;
        const communityService = yield* CommunityService;
        const sessionService = yield* SessionService;
        const postDeliveryService = yield* PostDeliveryService;
        const signupService = yield* SignupService;

        const render = Effect.fn('PlayerListService.render')(function* (
            sessionId: SessionIdType,
            now: Date,
            closing?: SessionStatusEnum.CANCELLED
        ) {
            const session = yield* sessionService.get(sessionId);
            const found = yield* Effect.fromOption(session).pipe(
                Effect.mapError(() => ActionFailedError.make({ failure: { code: 'session_not_found' } }))
            );
            const game = { ...found, status: closing ?? found.status };
            const { communityId } = game;
            const locale = yield* communityService.groupLocaleOf(communityId);
            const absent = yield* signupService.markedNoShows(sessionId);
            const { signed: field, keepers, waiting } = yield* seatService.players(sessionId, absent);
            const taken = field.length;
            const headline = listHeadline({ locale, game, taken, now });
            const nameOf = (entry: (typeof field)[number]) => {
                const name = safeName(entry.displayName);
                const host = 'hostName' in entry && isDefined(entry.hostName) ? safeName(entry.hostName) : null;
                const suffix = / (\+\d+)$/u.exec(name)?.[1];

                return isDefined(host) ? `${host} ${suffix ?? `+ ${name}`}` : name;
            };
            const closed = game.status === SessionStatusEnum.CANCELLED || game.status === SessionStatusEnum.MOVED;
            const title = isDefined(headline) ? [`<b>${headline}</b>`] : [];
            const isRecruiting = !closed && isDefined(headline);
            const limit = isDefined(game.capacityMax) ? ` ${{ uk: 'з', en: 'of', de: 'von' }[locale]} ${game.capacityMax}` : '';
            const count = isRecruiting
                ? `${{ uk: 'Хто грає', en: 'Players', de: 'Dabei' }[locale]} · ${taken}${limit}`
                : `<b>${{ uk: 'Склад', en: 'Lineup', de: 'Aufstellung' }[locale]} · ${taken + keepers.length}</b>`;
            const voted = new Set(isRecruiting && taken > 0 ? (yield* votes.signedUp(sessionId)).map(row => row.personId) : []);
            const yes = field.filter(row => voted.has(row.personId)).length;
            const explanation = isRecruiting && yes < taken ? [signupCounts(locale, yes, taken - yes)] : [];
            const names = [
                ...(isNotEmptyArray(field) ? [field.map(nameOf).join(', ')] : []),
                ...(isNotEmptyArray(keepers) ? [`🧤 ${keepers.map(nameOf).join(', ')}`] : [])
            ];
            const players = [
                [...title, count, ...explanation],
                ...(isNotEmptyArray(names) ? [names] : []),
                ...(isRecruiting && isNotEmptyArray(waiting)
                    ? [[`⏳ ${{ uk: 'Черга', en: 'Waitlist', de: 'Warteliste' }[locale]}: ${waiting.map(nameOf).join(', ')}`]]
                    : [])
            ];
            const parts = [
                ...(closed ? [title] : players),
                // Telegram never changes the text of a poll, so after a move only this line is right
                [
                    safeName(
                        formatSessionLabel(locale, {
                            ...game,
                            bookedFields: game.fieldsPlanned,
                            localTime: `${game.localTime}–${game.endTime}`
                        })
                    )
                ]
            ];
            const html = parts.map(lines => `<p>${lines.join('<br>')}</p>`).join('');

            return { communityId, content: () => ({ html, keyboard: [] }), refreshAt: isRecruiting ? game.startsAt : null };
        });

        const { publishPost, refreshPost: edit } = postDeliveryService.posts(GamePostKindEnum.LIST, render);

        const refreshPost = Effect.fn('PlayerListService.refreshPost')(function* (sessionId: SessionIdType, deadline?: Date) {
            const edited = yield* edit(sessionId, deadline);
            if (isDefined(edited)) {
                return;
            }
            const now = yield* DateTime.nowAsDate;
            if (isDefined(deadline) && now >= deadline) {
                return;
            }
            // Only the original poll authorisation covers the missing list. ChatService checks it again.
            const approved = yield* gamePostService.firstListApproval(sessionId, now);
            if (isDefined(approved)) {
                yield* publishPost({
                    sessionId,
                    now,
                    target: { chatId: approved.chatId, topicId: approved.topicId },
                    approval: { _tag: 'approver', tgUserId: approved.approver ?? approved.requester }
                }).pipe(
                    Effect.catchTag('TelegramApiError', error => Effect.logWarning('list_retry_failed', causeCodes(error), { sessionId }))
                );
            }
        });

        const collect = Effect.fn('PlayerListService.collect')(function* <Value, Failure, Requirements>(
            effect: Effect.Effect<Value, Failure, Requirements>
        ) {
            const lists = new Set<SessionIdType>();
            const polls = new Set<SessionIdType>();
            const value = yield* effect.pipe(Effect.provideService(GamePostService.changedLists, { lists, polls }));

            return { value, lists, polls };
        });

        const refreshLists = Effect.fn('PlayerListService.refreshLists')(function* (lists: ReadonlySet<SessionIdType>) {
            // Runs after the answer to Telegram and has to end before the request does
            const now = yield* DateTime.now;
            const deadline = DateTime.toDate(DateTime.add(now, { seconds: 35 }));
            for (const sessionId of lists) {
                yield* refreshPost(sessionId, deadline).pipe(
                    Effect.catchCause(cause => Effect.logWarning('[list] edit deferred', causeCodes(cause)))
                );
            }
        });

        return { render, collect, refreshLists, publishPost, refreshPost };
    })
}) {
    static readonly layer = Layer.effect(PlayerListService, PlayerListService.make);
}
