import { isDefined } from '@rnw-community/shared';
import { type SessionIdType, SessionStatusEnum } from '@rondo/contracts';
import {
    toShortId,
    gameRuleText,
    GameRulesService,
    ScheduleService,
    SquadService,
    TelegramAccountService,
    SessionService,
    formatSessionLabel,
    countOf,
    text,
    type SessionViewInterface
} from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { fieldButtons } from '../../@generic/util/field-buttons.util.ts';
import { gameCallback } from '../../@generic/util/game-callback.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { BoardService } from '../../board/service/board.service.ts';
import { rulesScreen } from '../screen/rules.screen.ts';
import { backRow } from '../util/back-row.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { ruleChoice } from '../util/rule-choice.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';

export class RecordMenuService extends Context.Service<RecordMenuService>()('@rondo/bot/RecordMenuService', {
    make: Effect.gen(function* () {
        const gameRules = yield* GameRulesService;
        const accounts = yield* TelegramAccountService;
        const sessions = yield* SessionService;
        const schedule = yield* ScheduleService;
        const squads = yield* SquadService;
        const { boardPageOf } = yield* BoardService;

        const recordRows = Effect.fn('RecordMenuService.recordRows')(function* ({
            user,
            game,
            teamCount,
            hasStarted
        }: {
            readonly user: MenuUserInterface;
            readonly game: SessionViewInterface;
            readonly teamCount: number;
            readonly hasStarted: boolean;
        }) {
            const { locale } = user;
            const page = teamCount > 0 ? yield* boardPageOf(game.id, locale) : null;
            const id = toShortId(game.id);
            const rules = yield* gameRules.settingsOf(game, teamCount);
            const fields = game.fieldsPlanned ?? 1;
            const settings = { text: gameRuleText.label(locale, rules, teamCount), callback_data: menuCallback.build('rr', id) };
            const post = { text: recordText(locale, 'postShort'), callback_data: menuCallback.build('rp', id) };
            const rows: ScreenInterface['keyboard'] = [
                ...(isDefined(page) ? [[{ text: text(locale, 'board'), web_app: { url: page } }]] : []),
                ...(hasStarted
                    ? [[post, { ...settings, text: `⚙️ ${recordText(locale, 'rulesTitle')}` }]]
                    : [
                          [
                              ...fieldButtons(locale, fields, count => gameCallback.build('pf', id, count)),
                              ...(fields > 2
                                  ? [{ text: `✓ ${countOf(locale, 'field', fields)}`, callback_data: gameCallback.build('pf', id, fields) }]
                                  : [])
                          ],
                          [settings]
                      ])
            ];
            return rows;
        });

        const cardRules = Effect.fn('RecordMenuService.cardRules')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            [kind = '', index, minutes]: readonly string[]
        ) {
            const game = yield* sessions.require(user.communityId, sessionId);
            const teamCount = (yield* squads.storedTeams(sessionId)).length;
            const { locale } = user;
            const before = yield* gameRules.settingsOf(game, teamCount);
            const input = { locale, rules: before, teamCount, kind, fields: game.fieldsPlanned ?? 1 };
            const typed =
                index === 'typed' && isDefined(minutes)
                    ? ruleChoice.readMinutes({ kind, locale, duration: before.duration }, minutes)
                    : null;
            const selected = ruleChoice.selected(input, index);
            if (isDefined(index) && !isDefined(typed) && !isDefined(selected)) {
                return null;
            }
            const patch = typed?.patch ?? selected?.patch;
            const writable = game.status !== SessionStatusEnum.CANCELLED && game.status !== SessionStatusEnum.MOVED;
            if (writable && isDefined(patch) && selected?.isChosen !== true) {
                const actorPersonId = yield* accounts.personIdOf(user.tgUserId);
                if (isDefined(patch.duration)) {
                    const { shortened } = yield* schedule.update({
                        before: game,
                        actorPersonId,
                        timezone: user.timezone,
                        patch: { duration: patch.duration }
                    });
                    return ruleChoice.receipt({ ...input, rules: { ...before, duration: patch.duration } }, shortened);
                }
                yield* gameRules.setRules({ game, teamCount: teamCount || null, patch, actorPersonId });
            }
            if (writable && isDefined(patch)) {
                const current = yield* sessions.require(user.communityId, sessionId);
                const updated = yield* gameRules.settingsOf(current, teamCount);
                return `✓ ${ruleChoice.label({ locale, rules: updated, kind, teamCount, fields: current.fieldsPlanned ?? 1 })}`;
            }
            const data = (key: string, position?: string) =>
                menuCallback.build('rr', toShortId(sessionId), key, ...(isDefined(position) ? [position] : []));
            return rulesScreen({
                locale,
                when: formatSessionLabel(locale, { localDate: game.localDate, localTime: `· ${game.localTime}–${game.endTime}` }),
                rules: before,
                teamCount,
                fields: game.fieldsPlanned ?? 1,
                kind,
                notice: typed?.notice ?? null,
                data,
                back: backRow(user, sessionId)
            });
        });
        return { recordRows, cardRules };
    })
}) {
    static readonly layer = Layer.effect(RecordMenuService, RecordMenuService.make);
}
