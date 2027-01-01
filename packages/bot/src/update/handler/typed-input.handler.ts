import { isDefined, isBoolean } from '@rnw-community/shared';
import { AwaitingEnum, DraftSchema, type TypedReplySchema } from '@rondo/contracts';
import { DbService, type processedUpdate } from '@rondo/db';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { handleGameInput } from '../../game/handler/handle-game-input.handler.ts';
import { handleNewGameInput } from '../../game/handler/handle-new-game-input.handler.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { decodeNewDraft } from '../../game/util/decode-new-draft.util.ts';
import { ruleChoice } from '../../record/util/rule-choice.util.ts';
import { TeamEntryService } from '../../team/service/team-entry.service.ts';
import { decodeTeamsDraft } from '../../team/util/decode-teams-draft.util.ts';
import { UpdateLeaseService } from '../service/update-lease.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MessageType } from '@rondo/telegram';

const readDuration = Schema.decodeUnknownOption(DraftSchema.cases.duration);

const readInput = Effect.fn('Bot.readInput')(function* (user: MenuUserInterface, message: MessageType) {
    const dialogService = yield* DialogService;
    const { rulesPage } = yield* GameListService;
    const { handleTeamsInput } = yield* TeamEntryService;

    const state = yield* dialogService.load(user.tgUserId, user.now);
    if (Option.isNone(state) || !isDefined(state.value.awaiting)) {
        return false;
    }

    if (state.value.communityId !== user.communityId) {
        yield* dialogService.showDialog(user, { messageId: null, screen: { text: menuText(user.locale, 'revoked'), keyboard: [] } });
        return true;
    }

    const duration = readDuration(state.value.draft);
    if (Option.isSome(duration)) {
        const text = ruleChoice.numeric(message.text ?? '');
        const { messageId, revision } = state.value;
        if (!isDefined(text)) {
            return false;
        }
        const taken = yield* dialogService.takeAwaiting(user.tgUserId, revision, user.now);
        if (Option.isNone(taken)) {
            return false;
        }
        const result = yield* rulesPage(user, duration.value.sessionId, [duration.value.match === true ? 'm' : 'l', 'typed', text]);
        if (!isDefined(result)) {
            return false;
        }
        const saved = result.awaiting
            ? yield* dialogService.write(
                  { ...user, messageId: null, awaiting: AwaitingEnum.DURATION, draft: duration.value },
                  taken.value.revision
              )
            : Option.none();
        yield* dialogService.showDialog(user, {
            messageId: null,
            screen: result.view,
            revision: Option.getOrNull(saved)?.revision,
            clearId: messageId
        });
        return true;
    }

    const draft = decodeNewDraft(state.value.draft);
    if (Option.isNone(draft)) {
        const textInput = message.text?.trim() ?? '';
        const teams = decodeTeamsDraft(state.value.draft);
        if (Option.isNone(teams)) {
            return yield* handleGameInput(user, state.value, textInput);
        }
        const outcome = yield* handleTeamsInput(user, { draft: teams.value, revision: state.value.revision }, textInput);
        return isBoolean(outcome) ? outcome : ({ _tag: 'teams', sessionId: teams.value.sessionId, outcome } as const);
    }

    const location = isDefined(message.location) ? { lat: message.location.latitude, lng: message.location.longitude } : null;

    return yield* handleNewGameInput({
        user,
        row: state.value,
        draft: draft.value,
        input: { text: message.text?.trim() ?? null, location }
    });
});

export const typedInput = Effect.fn('Bot.typedInput')(function* (
    user: MenuUserInterface,
    message: MessageType,
    claim: typeof processedUpdate.$inferSelect
) {
    const db = yield* DbService;
    const { saveReply } = yield* UpdateLeaseService;
    const screens: Extract<typeof TypedReplySchema.Type.reply, { _tag: 'screen' }>[] = [];
    const input = readInput(user, message).pipe(
        Effect.provideService(DialogService.pendingScreen, screens),
        Effect.map(result => (isBoolean(result) ? (screens[0] ?? result) : result)),
        Effect.tap(reply => saveReply(claim, user, reply))
    );
    return yield* db.transaction(() => input);
});
