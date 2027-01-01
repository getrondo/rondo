import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    AwaitingEnum,
    type SessionIdType,
    type PasteSchema,
    type DraftSchema,
    type DraftStateSchema,
    type TypedReplySchema
} from '@rondo/contracts';
import {
    TelegramAccountService,
    TeamDraftService,
    SignupService,
    LineupPasteService,
    openQuestion,
    withChange,
    setColour,
    badgeOfColour,
    playersOf,
    isSameName
} from '@rondo/core';
import { DbService } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureText } from '../../@generic/util/failure-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { questionScreen } from '../screen/question.screen.ts';
import { placeGuests } from '../util/place-guests.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import { TeamRosterService } from './team-roster.service.ts';
import { TeamViewService } from './team-view.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

type TeamReply = Extract<typeof TypedReplySchema.Type.reply, { _tag: 'teams' }>;

interface TypedTeams {
    readonly draft: typeof DraftSchema.cases.teams.Type;
    readonly revision: number;
}

const hostWithGuests = /^(?<name>[^\n+]*[^\s+])\s*\+\s*(?<count>[1-9])$/u;

export class TeamEntryService extends Context.Service<TeamEntryService>()('@rondo/bot/TeamEntryService', {
    make: Effect.gen(function* () {
        const teamDraftService = yield* TeamDraftService;
        const dialogService = yield* DialogService;
        const signupService = yield* SignupService;
        const db = yield* DbService;
        const lineupPasteService = yield* LineupPasteService;
        const telegramAccountService = yield* TelegramAccountService;
        const { sendPrivate } = yield* PrivateChatService;
        const { showEditor, loadView, showTeams, offerRebuild } = yield* TeamViewService;
        const { joinTyped } = yield* TeamRosterService;

        const changeLatest = Effect.fn('TeamEntryService.changeLatest')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            transform: (state: typeof DraftStateSchema.Type) => typeof DraftStateSchema.Type
        ) {
            const row = yield* teamDraftService.requireDraft(sessionId);

            return yield* teamDraftService.change(
                {
                    sessionId,
                    version: row.version,
                    key: `${user.tgUserId}:typed:${row.version}`,
                    actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
                },
                state => Effect.succeed(transform(state))
            );
        });

        const placePaste = Effect.fn('TeamEntryService.placePaste')(function* ({
            user,
            sessionId,
            paste,
            addUnknown
        }: {
            readonly user: MenuUserInterface;
            readonly sessionId: SessionIdType;
            readonly paste: typeof PasteSchema.Type;
            readonly addUnknown: boolean | null;
        }) {
            const { ambiguous, unknown } = openQuestion(paste);

            if (ambiguous >= 0 || (isNotEmptyArray(unknown) && !isDefined(addUnknown))) {
                return { _tag: 'question' as const, paste };
            }

            const placed = yield* lineupPasteService.apply(
                { communityId: user.communityId, sessionId, actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId) },
                paste,
                addUnknown ?? false
            );
            yield* changeLatest(user, sessionId, state => {
                const {
                    teams,
                    added: [guest]
                } = placed;
                const mentioned = new Set(teams.flat());
                const next: typeof DraftStateSchema.Type = {
                    ...withChange(state, {
                        teams,
                        ...(isDefined(guest)
                            ? { roster: { _tag: 'guest' as const, personId: guest.personId, version: guest.version } }
                            : {}),
                        pending: playersOf(state).filter(personId => !mentioned.has(personId)),
                        keepers: [...new Set([...state.keepers, ...placed.keepers])],
                        locks: []
                    }),
                    keeperEdits: [...new Set([...(state.keeperEdits ?? []), ...placed.keepers])]
                };

                const coloured = placed.colours.reduce(
                    (current, colour, team) => (isDefined(colour) && team < teams.length ? setColour(current, team, colour) : current),
                    next
                );
                return { ...coloured, history: placed.added.length > 1 ? [] : next.history };
            });

            return {
                _tag: 'placed' as const,
                notes: [
                    teamsText(user.locale, 'pasted'),
                    ...(isNotEmptyArray(placed.queued)
                        ? [teamsText(user.locale, 'queued', { names: escapeHtml(placed.queued.join(', ')) })]
                        : []),
                    ...placed.twice.map(entry =>
                        teamsText(user.locale, 'twice', {
                            name: escapeHtml(entry.name),
                            badge: badgeOfColour(placed.colours[entry.team])?.badge ?? `${entry.team + 1}.`
                        })
                    )
                ]
            };
        });

        const showPasted = Effect.fn('TeamEntryService.showPasted')(function* ({
            user,
            sessionId,
            messageId,
            outcome
        }: {
            readonly user: MenuUserInterface;
            readonly sessionId: SessionIdType;
            readonly messageId: number | null;
            readonly outcome: TeamReply['outcome'];
        }) {
            if (outcome._tag === 'choice') {
                yield* showTeams(user, messageId, { sessionId, screen: outcome.screen });
                return;
            }
            if (outcome._tag === 'placed') {
                yield* showEditor({ user, sessionId, messageId, notes: outcome.notes });

                return;
            }

            const view = yield* loadView(user, sessionId);
            const screen = questionScreen(user, outcome.paste, { sessionId, version: outcome.version ?? view.row.version, page: 0 });
            yield* showTeams(user, messageId, {
                sessionId,
                screen: screen ?? editorScreen(user, view),
                draft: { paste: outcome.paste }
            });
        });

        const showTyped = (user: MenuUserInterface, { sessionId, outcome }: TeamReply) =>
            showPasted({ user, sessionId, messageId: null, outcome }).pipe(
                Effect.catchTag('ActionFailedError', error =>
                    error.failure.code === 'session_not_found'
                        ? sendPrivate(user.chatId, failureText(user.locale, error.failure).text).pipe(Effect.asVoid)
                        : offerRebuild(user, null, error).pipe(Effect.asVoid)
                )
            );

        const typedInput = Effect.fn('TeamEntryService.typedInput')(function* (user: MenuUserInterface, row: TypedTeams, text: string) {
            const { draft } = row;
            const { sessionId } = draft;
            const view = yield* loadView(user, sessionId);
            const named = draft.step === 'guest' && !text.includes('\n');
            const typed = hostWithGuests.exec(text);
            const host = view.inputs.members.find(member => !member.isGuest && isSameName(member.displayName, typed?.groups?.name ?? ''));
            const teams = text.includes('\n') ? yield* lineupPasteService.parse(text, user.timezone) : null;
            if (!named && !isDefined(teams) && (!isDefined(typed) || !isDefined(host))) {
                return false;
            }

            const consumed = yield* dialogService.consume(user, row.revision);
            if (Option.isNone(consumed)) {
                return true;
            }
            // Match paste taps and guest buttons: lock the draft before changing the roster
            const version = yield* teamDraftService.lockedVersion(sessionId);
            if (isDefined(teams)) {
                const paste = yield* lineupPasteService.resolve(user.communityId, sessionId, teams);
                const result = yield* placePaste({ user, sessionId, paste, addUnknown: null });
                if (result._tag === 'placed') {
                    return result;
                }
                // A new paste must never accept a button from an older question on the same roster
                const question = { ...paste, revision: consumed.value.revision };
                const next = { ...draft, step: 'editor' as const, host: null, paste: question };
                yield* dialogService.write(
                    { ...user, messageId: null, awaiting: AwaitingEnum.TEAMS, draft: next },
                    consumed.value.revision
                );
                return { ...result, paste: question, version: version ?? view.row.version };
            }
            if (named && draft.host === 'n') {
                const joined = yield* joinTyped(user, view, text);
                if (isDefined(joined)) {
                    return joined;
                }
            }

            const hostPersonId = named ? (playersOf(view.row.state).find(id => id === draft.host) ?? null) : (host?.personId ?? null);
            const count = named ? 1 : Number(typed?.groups?.count);
            const name = named ? text.slice(0, 40) : null;
            const change = {
                communityId: user.communityId,
                sessionId,
                actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
            };
            const added = yield* signupService.addGuests(change, { hostPersonId, count, name });
            yield* changeLatest(user, sessionId, state => placeGuests(state, state, { added, host: hostPersonId }));
            const names = escapeHtml(name ?? `${host?.displayName} +${count}`);
            return { _tag: 'placed', notes: [teamsText(user.locale, 'guestsAdded', { names })] } as const;
        });

        const handleTeamsInput = (user: MenuUserInterface, row: TypedTeams, text: string) =>
            db
                .transaction(() => typedInput(user, row, text))
                .pipe(
                    Effect.catchTag('ActionFailedError', error =>
                        Effect.succeed({ _tag: 'placed', notes: [failureText(user.locale, error.failure).text] } as const)
                    )
                );

        return { handleTeamsInput, placePaste, showPasted, showTyped };
    })
}) {
    static readonly layer = Layer.effect(TeamEntryService, TeamEntryService.make);
}
