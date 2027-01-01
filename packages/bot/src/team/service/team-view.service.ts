import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type DraftSchema, AwaitingEnum, SessionStatusEnum, SignupStatusEnum } from '@rondo/contracts';
import {
    toShortId,
    type ActionFailedError,
    TelegramAccountService,
    LineupPlanService,
    CommunityService,
    TeamDraftService,
    TeamInputService,
    TeamScheduleService,
    SeatService,
    SignupService,
    PersonService,
    rebalanced,
    queueOf
} from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { decodePaste } from '../util/decode-paste.util.ts';
import { decodeTeamsDraft } from '../util/decode-teams-draft.util.ts';
import { stackRows } from '../util/stack-rows.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

type Loaded = Pick<EditorViewInterface, 'row' | 'inputs'>;
type ViewOptions = Partial<Pick<EditorViewInterface, 'page' | 'notes' | 'after'>> & { readonly undo?: boolean };

export class TeamViewService extends Context.Service<TeamViewService>()('@rondo/bot/TeamViewService', {
    make: Effect.gen(function* () {
        const telegramAccountService = yield* TelegramAccountService;
        const lineupPlanService = yield* LineupPlanService;
        const communityService = yield* CommunityService;
        const teamDraftService = yield* TeamDraftService;
        const teamInputService = yield* TeamInputService;
        const teamScheduleService = yield* TeamScheduleService;
        const seatService = yield* SeatService;
        const signupService = yield* SignupService;
        const personService = yield* PersonService;
        const dialogService = yield* DialogService;

        const { showScreen } = yield* PrivateChatService;

        const planOf = Effect.fn('TeamViewService.planOf')(function* (
            user: MenuUserInterface,
            loaded: Loaded,
            retryToken: string | null = null
        ) {
            return yield* lineupPlanService.plan({
                communityId: user.communityId,
                sessionId: loaded.row.sessionId,
                locale: yield* communityService.groupLocaleOf(user.communityId),
                diffLocale: user.locale,
                privateChatId: user.chatId,
                fallback: yield* communityService.mainGroupOf(user.communityId),
                loaded,
                retryToken
            });
        });

        const viewOf = Effect.fn('TeamViewService.viewOf')(function* (user: MenuUserInterface, loaded: Loaded, options: ViewOptions) {
            const { sessionId } = loaded.row;
            const roster = yield* seatService.roster(sessionId);
            // Poll votes can change seats without changing the draft version. Posted squads also include unsigned players.
            const seated = roster.filter(entry => entry.status === SignupStatusEnum.IN);
            const { seats } = loaded.inputs;
            const changed = seated.length !== seats.size || seated.some(entry => seats.get(entry.personId) !== entry.role);
            let opened = loaded;
            if (changed && options.undo !== true) {
                const actor = yield* telegramAccountService.personIdOf(user.tgUserId);
                opened = yield* teamDraftService.open(user.communityId, sessionId, actor);
            }

            const plan = yield* planOf(user, opened);
            const pages = Math.max(1, Math.ceil(opened.row.state.teams.length / 2));
            const names = yield* personService.namesOf([...opened.row.state.joined, ...opened.row.state.left]);

            return {
                row: opened.row,
                inputs: opened.inputs,
                plan,
                roster,
                waiting: queueOf(roster).map(entry => entry.displayName),
                joinedNames: opened.row.state.joined.map(personId => names.get(personId) ?? '?'),
                leftNames: opened.row.state.left.map(personId => names.get(personId) ?? '?'),
                noShows: opened.inputs.game.status === SessionStatusEnum.PLAYED ? yield* signupService.markedNoShows(sessionId) : null,
                selected: null,
                page: Math.min(options.page ?? 0, pages - 1),
                notes: options.notes ?? [],
                after: options.after ?? null,
                offerLevels: false
            } satisfies EditorViewInterface;
        });

        const loadView = Effect.fn('TeamViewService.loadView')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            options: ViewOptions & { readonly place?: boolean; readonly offerLevels?: boolean; readonly rebuildVersion?: number } = {}
        ) {
            const actor = yield* telegramAccountService.personIdOf(user.tgUserId);
            // Syncing an old Undo screen before the guarded write can itself change the draft
            if (options.undo === true || isDefined(options.rebuildVersion)) {
                const inputs = yield* teamInputService.load(user.communityId, sessionId);
                const row =
                    options.undo === true
                        ? yield* teamDraftService.requireDraft(sessionId)
                        : yield* teamDraftService.create(inputs, actor, options.rebuildVersion);
                return yield* viewOf(user, { row, inputs }, options);
            }
            const loaded = yield* teamDraftService.open(user.communityId, sessionId, actor);
            const placed =
                options.place === true && isNotEmptyArray(loaded.row.state.pending)
                    ? yield* teamDraftService.change(
                          { sessionId, version: loaded.row.version, key: `place:${loaded.row.version}`, actorPersonId: actor },
                          state => Effect.succeed(rebalanced(loaded.inputs, state))
                      )
                    : null;
            const opened = { row: placed?.row ?? loaded.row, inputs: loaded.inputs };
            const view = yield* viewOf(user, opened, options);

            return options.offerLevels === true
                ? { ...view, offerLevels: yield* teamScheduleService.claimLevelsOffer(user.communityId, actor, user.now) }
                : view;
        });

        const showTeams = Effect.fn('TeamViewService.showTeams')(function* (
            user: MenuUserInterface,
            messageId: number | null,
            content: {
                readonly sessionId: SessionIdType;
                readonly screen: ScreenInterface;
                readonly draft?: Partial<typeof DraftSchema.cases.teams.Type>;
            }
        ) {
            const screen = { text: content.screen.text, keyboard: stackRows(content.screen.keyboard) };
            const draft: typeof DraftSchema.cases.teams.Type = {
                flow: 'teams',
                sessionId: content.sessionId,
                step: 'editor',
                host: null,
                paste: null,
                ...content.draft
            };
            const question = decodePaste(draft.paste);
            if (!isDefined(messageId) && Option.isSome(question)) {
                const live = yield* dialogService.load(user.tgUserId, user.now).pipe(Effect.map(Option.getOrNull));
                const teams = Option.getOrNull(decodeTeamsDraft(live?.draft));
                if (isDefined(live) && !isDefined(teams)) {
                    return yield* showScreen(user.chatId, messageId, screen);
                }
                const current = Option.getOrNull(decodePaste(teams?.paste));
                if (isDefined(live) && isDefined(current) && current.revision >= question.value.revision) {
                    if (current.revision > question.value.revision || isDefined(live.messageId)) {
                        return live.messageId;
                    }
                    return yield* dialogService.showDialog(user, { messageId, screen, revision: live.revision });
                }
                const restored = yield* dialogService.write(
                    { ...user, messageId, awaiting: AwaitingEnum.TEAMS, draft },
                    live?.revision ?? null
                );
                return yield* dialogService.showDialog(user, { messageId, screen, revision: Option.getOrNull(restored)?.revision });
            }
            const shownId = yield* showScreen(user.chatId, messageId, screen);
            const live = yield* dialogService.load(user.tgUserId, user.now);
            const isOtherFlow = Option.exists(live, row => row.messageId !== shownId && Option.isNone(decodeTeamsDraft(row.draft)));

            if (!isOtherFlow) {
                yield* dialogService.write({ ...user, messageId: shownId, awaiting: AwaitingEnum.TEAMS, draft }, null);
            }

            return shownId;
        });

        const offerRebuild = Effect.fn('TeamViewService.offerRebuild')(function* (
            user: MenuUserInterface,
            messageId: number | null,
            error: ActionFailedError
        ) {
            if (error.failure.code !== 'draft_unreadable') {
                return yield* error;
            }

            const { sessionId, version } = error.failure;
            return yield* showScreen(user.chatId, messageId, {
                text: menuText(user.locale, 'reasonDraftUnreadable'),
                keyboard: [
                    [
                        {
                            text: teamsText(user.locale, 'rebuild'),
                            callback_data: teamsCallback.build({ sessionId, version, page: 0 }, 'RB')
                        }
                    ],
                    [{ text: teamsText(user.locale, 'toGame'), callback_data: menuCallback.build('g', toShortId(sessionId)) }]
                ]
            });
        });

        const showEditor = Effect.fn('TeamViewService.showEditor')(function* ({
            user,
            sessionId,
            messageId,
            notes
        }: {
            readonly user: MenuUserInterface;
            readonly sessionId: SessionIdType;
            readonly messageId: number | null;
            readonly notes: readonly string[];
        }) {
            const view = yield* loadView(user, sessionId, { notes });
            yield* showTeams(user, messageId, { sessionId, screen: editorScreen(user, view) });
        });

        return { planOf, viewOf, loadView, showTeams, showEditor, offerRebuild };
    })
}) {
    static readonly layer = Layer.effect(TeamViewService, TeamViewService.make);
}
