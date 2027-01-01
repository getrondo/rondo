import { isDefined, isBoolean } from '@rnw-community/shared';
import { AwaitingEnum, DraftSchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { handleGameInput } from '../../game/handler/handle-game-input.handler.ts';
import { handleNewGameInput } from '../../game/handler/handle-new-game-input.handler.ts';
import { GameListService } from '../../game/service/game-list.service.ts';
import { decodeNewDraft } from '../../game/util/decode-new-draft.util.ts';
import { ruleChoice } from '../../record/util/rule-choice.util.ts';
import { TeamEntryService } from '../../team/service/team-entry.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { MessageType } from '@rondo/telegram';

const readDuration = Schema.decodeUnknownOption(DraftSchema.cases.duration);

export const typedInput = Effect.fn('Bot.typedInput')(function* (user: MenuUserInterface, message: MessageType, updateId: number) {
    const dialogService = yield* DialogService;
    const { rulesPage } = yield* GameListService;
    const { showScreen, showRevoked, clearKeyboard } = yield* PrivateChatService;
    const { handleTeamsInput } = yield* TeamEntryService;

    const state = yield* dialogService.load(user.tgUserId, user.now);
    if (Option.isNone(state) || !isDefined(state.value.awaiting)) {
        return false;
    }

    if (state.value.communityId !== user.communityId) {
        yield* showRevoked(user, null);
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
        if (isDefined(messageId)) {
            yield* clearKeyboard(user.chatId, messageId);
        }
        const result = yield* rulesPage(user, duration.value.sessionId, [duration.value.match === true ? 'm' : 'l', 'typed', text]);
        if (!isDefined(result)) {
            return false;
        }
        const shown = yield* showScreen(user.chatId, null, result.view);
        if (result.awaiting) {
            yield* dialogService.write(
                { ...user, messageId: shown, awaiting: AwaitingEnum.DURATION, draft: duration.value },
                taken.value.revision
            );
        }
        return true;
    }

    const draft = decodeNewDraft(state.value.draft);
    if (Option.isNone(draft)) {
        const textInput = message.text?.trim() ?? '';
        const result = yield* handleGameInput(user, state.value, textInput);
        return isBoolean(result) ? result : yield* handleTeamsInput(user, { ...result, updateId }, textInput);
    }

    const location = isDefined(message.location) ? { lat: message.location.latitude, lng: message.location.longitude } : null;

    return yield* handleNewGameInput({
        user,
        row: state.value,
        draft: draft.value,
        input: { text: message.text?.trim() ?? null, location }
    });
});
