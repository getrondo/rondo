import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { AwaitingEnum, DraftSchema, PasteSchema } from '@rondo/contracts';
import {
    queueOf,
    SeatService,
    TelegramAccountService,
    PersonService,
    CommunityService,
    rebalanced,
    type DraftRowInterface,
    LineupPlanService,
    TeamDraftService,
    TeamInputService,
    TeamScheduleService
} from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { showScreen } from '../show-screen';

import { stackRows } from './teams-editor.screen';

import type { MenuUser, Screen } from '../screen.interface';
import type { EditorView } from './teams-view.interface';

export const decodePaste = Schema.decodeUnknownOption(PasteSchema);
export const decodeTeamsDraft = Schema.decodeUnknownOption(DraftSchema.cases.teams);

export const actorOf = (user: MenuUser) =>
    Effect.gen(function* () {
        const telegramAccountService = yield* TelegramAccountService;
        return yield* telegramAccountService.personIdOf(user.tgUserId);
    });

export const planOf = Effect.fn('Bot.teamsPlan')(function* (
    user: MenuUser,
    loaded: { readonly row: DraftRowInterface; readonly inputs: EditorView['inputs'] },
    retryToken: string | null = null
) {
    const lineupPlanService = yield* LineupPlanService;
    const communityService = yield* CommunityService;

    return yield* lineupPlanService.plan({
        communityId: user.communityId,
        sessionId: loaded.row.sessionId,
        locale: yield* communityService.groupLocaleOf(user.communityId),
        privateChatId: user.chatId,
        fallback: yield* communityService.mainGroupOf(user.communityId),
        loaded,
        retryToken
    });
});

export const loadView = Effect.fn('Bot.loadTeamsView')(function* (
    user: MenuUser,
    sessionId: string,
    options: {
        readonly page?: number;
        readonly notes?: readonly string[];
        readonly after?: EditorView['after'];
        readonly row?: DraftRowInterface;
        readonly offerLevels?: boolean;
        readonly place?: boolean;
    } = {}
) {
    const teamInputService = yield* TeamInputService;
    const teamDraftService = yield* TeamDraftService;
    const teamScheduleService = yield* TeamScheduleService;
    const seatService = yield* SeatService;
    const personService = yield* PersonService;

    const actor = yield* actorOf(user);
    const loaded = isDefined(options.row)
        ? { row: options.row, inputs: yield* teamInputService.load(user.communityId, sessionId) }
        : yield* teamDraftService.open(user.communityId, sessionId, actor);
    const placed =
        options.place === true && isNotEmptyArray(loaded.row.state.pending)
            ? yield* teamDraftService.change(
                  { sessionId, version: loaded.row.version, key: `place:${loaded.row.version}`, actorPersonId: actor },
                  state => Effect.succeed(rebalanced(loaded.inputs, state))
              )
            : null;
    const opened = { row: placed?.row ?? loaded.row, inputs: loaded.inputs };
    const plan = yield* planOf(user, opened);
    const pages = Math.max(1, Math.ceil(opened.row.state.teams.length / 2));
    const roster = yield* seatService.roster(sessionId);
    const names = yield* personService.namesOf([...opened.row.state.joined, ...opened.row.state.left]);

    return {
        row: opened.row,
        inputs: opened.inputs,
        plan,
        waiting: queueOf(roster).map(entry => entry.displayName),
        joinedNames: opened.row.state.joined.map(personId => names.get(personId) ?? '?'),
        leftNames: opened.row.state.left.map(personId => names.get(personId) ?? '?'),
        selected: null,
        page: Math.min(options.page ?? 0, pages - 1),
        notes: options.notes ?? [],
        after: options.after ?? null,
        offerLevels: options.offerLevels === true && (yield* teamScheduleService.claimLevelsOffer(user.communityId, actor, user.now))
    } satisfies EditorView;
});

export const showTeams = Effect.fn('Bot.showTeams')(function* (
    user: MenuUser,
    messageId: number | null,
    content: { readonly sessionId: string; readonly screen: Screen; readonly draft?: Partial<typeof DraftSchema.cases.teams.Type> }
) {
    const dialogService = yield* DialogService;

    const shownId = yield* showScreen(user.chatId, messageId, { text: content.screen.text, keyboard: stackRows(content.screen.keyboard) });
    const draft: typeof DraftSchema.cases.teams.Type = {
        flow: 'teams',
        sessionId: content.sessionId,
        step: 'editor',
        host: null,
        paste: null,
        ...content.draft
    };
    const live = yield* dialogService.load(user.tgUserId, user.now);
    const isOtherFlow = Option.exists(live, row => row.messageId !== shownId && Option.isNone(decodeTeamsDraft(row.draft)));

    if (isOtherFlow) {
        return shownId;
    }

    yield* dialogService.save({
        tgUserId: user.tgUserId,
        communityId: user.communityId,
        messageId: shownId,
        awaiting: AwaitingEnum.TEAMS,
        draft,
        now: user.now
    });

    return shownId;
});
