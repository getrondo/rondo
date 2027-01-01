import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { AwaitingEnum, type DraftSchema } from '@rondo/contracts';
import {
    TelegramAccountService,
    type DraftRowInterface,
    LineupPlanService,
    CommunityService,
    TeamInputService,
    TeamDraftService,
    TeamScheduleService,
    SeatService,
    PersonService,
    rebalanced,
    queueOf
} from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { decodeTeamsDraft } from '../util/decode-teams-draft.util.ts';
import { stackRows } from '../util/stack-rows.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export class TeamViewService extends Context.Service<TeamViewService>()('@rondo/bot/TeamViewService', {
    make: Effect.gen(function* () {
        const telegramAccountService = yield* TelegramAccountService;
        const lineupPlanService = yield* LineupPlanService;
        const communityService = yield* CommunityService;
        const teamInputService = yield* TeamInputService;
        const teamDraftService = yield* TeamDraftService;
        const teamScheduleService = yield* TeamScheduleService;
        const seatService = yield* SeatService;
        const personService = yield* PersonService;
        const dialogService = yield* DialogService;

        const { showScreen } = yield* PrivateChatService;

        const planOf = Effect.fn('TeamViewService.planOf')(function* (
            user: MenuUserInterface,
            loaded: { readonly row: DraftRowInterface; readonly inputs: EditorViewInterface['inputs'] },
            retryToken: string | null = null
        ) {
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

        const loadView = Effect.fn('TeamViewService.loadView')(function* (
            user: MenuUserInterface,
            sessionId: string,
            options: {
                readonly page?: number;
                readonly notes?: readonly string[];
                readonly after?: EditorViewInterface['after'];
                readonly row?: DraftRowInterface;
                readonly offerLevels?: boolean;
                readonly place?: boolean;
            } = {}
        ) {
            const actor = yield* telegramAccountService.personIdOf(user.tgUserId);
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
                offerLevels:
                    options.offerLevels === true && (yield* teamScheduleService.claimLevelsOffer(user.communityId, actor, user.now))
            } satisfies EditorViewInterface;
        });

        const showTeams = Effect.fn('TeamViewService.showTeams')(function* (
            user: MenuUserInterface,
            messageId: number | null,
            content: {
                readonly sessionId: string;
                readonly screen: ScreenInterface;
                readonly draft?: Partial<typeof DraftSchema.cases.teams.Type>;
            }
        ) {
            const shownId = yield* showScreen(user.chatId, messageId, {
                text: content.screen.text,
                keyboard: stackRows(content.screen.keyboard)
            });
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

            yield* dialogService.write({ ...user, messageId: shownId, awaiting: AwaitingEnum.TEAMS, draft }, null);

            return shownId;
        });

        const showEditor = Effect.fn('TeamViewService.showEditor')(function* ({
            user,
            sessionId,
            messageId,
            notes
        }: {
            readonly user: MenuUserInterface;
            readonly sessionId: string;
            readonly messageId: number | null;
            readonly notes: readonly string[];
        }) {
            const view = yield* loadView(user, sessionId, { notes });
            yield* showTeams(user, messageId, { sessionId, screen: editorScreen(user, view) });
        });

        return { planOf, loadView, showTeams, showEditor };
    })
}) {
    static readonly layer = Layer.effect(TeamViewService, TeamViewService.make);
}
