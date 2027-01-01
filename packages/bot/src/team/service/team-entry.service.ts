import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type SessionIdType, type PasteSchema, type DraftSchema, type DraftStateSchema, SignupStatusEnum } from '@rondo/contracts';
import {
    TelegramAccountService,
    TeamDraftService,
    SignupService,
    teamIndexOf,
    movePlayers,
    LineupPasteService,
    openQuestion,
    withChange,
    setColour,
    badgeOfColour,
    playersOf,
    isSameName
} from '@rondo/core';
import { DbService, processedUpdate, requireStored } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import { and, eq, isNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { failureText } from '../../@generic/util/failure-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { questionScreen } from '../screen/question.screen.ts';
import { teamsText } from '../util/teams-text.util.ts';

import { TeamRosterService } from './team-roster.service.ts';
import { TeamViewService } from './team-view.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

interface TypedTeams {
    readonly draft: typeof DraftSchema.cases.teams.Type;
    readonly revision: number;
    readonly updateId: number;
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

        const claimTyped = Effect.fn('TeamEntryService.claimTyped')(function* (user: MenuUserInterface, row: TypedTeams) {
            const claimed = yield* dialogService.consume(user, row.revision);
            if (Option.isNone(claimed)) {
                return false;
            }

            // Match paste taps and guest buttons: lock the draft before changing the roster
            yield* teamDraftService.lockedVersion(row.draft.sessionId);

            return true;
        });

        const saveReceipt = Effect.fn('TeamEntryService.saveReceipt')(function* ({ updateId, draft }: TypedTeams) {
            const [receipt] = yield* db
                .update(processedUpdate)
                .set({ guestSessionId: draft.sessionId })
                .where(and(eq(processedUpdate.updateId, updateId), isNull(processedUpdate.guestSessionId)))
                .returning({ updateId: processedUpdate.updateId });
            yield* requireStored(receipt);
        });

        const addTypedGuests = Effect.fn('TeamEntryService.addTypedGuests')(
            function* ({
                user,
                row,
                guest
            }: {
                readonly user: MenuUserInterface;
                readonly row: TypedTeams;
                readonly guest: Parameters<SignupService['Service']['addGuests']>[1];
            }) {
                const { sessionId } = row.draft;
                if (!(yield* claimTyped(user, row))) {
                    return false;
                }

                const change = {
                    communityId: user.communityId,
                    sessionId,
                    actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
                };
                const added = yield* signupService.addGuests(change, guest);
                const seated = added.filter(entry => entry.status === SignupStatusEnum.IN).map(entry => entry.personId);
                yield* changeLatest(user, sessionId, state => {
                    const hostTeam = isDefined(guest.hostPersonId) ? teamIndexOf(state, guest.hostPersonId) : -1;
                    const sizes = state.teams.map(members => members.length);
                    const team = hostTeam >= 0 ? hostTeam : sizes.indexOf(Math.min(...sizes));

                    return movePlayers(state, seated, team);
                });
                yield* saveReceipt(row);

                return true;
            },
            work => db.transaction(() => work)
        );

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
                const playing = new Set([...state.teams.flat(), ...state.pending, ...placed.teams.flat()]);
                const teams = placed.teams.map(members => members.filter(personId => playing.has(personId)));
                const mentioned = new Set(teams.flat());
                const next: typeof DraftStateSchema.Type = {
                    ...withChange(state, {
                        teams,
                        pending: [...playing].filter(personId => !mentioned.has(personId)),
                        keepers: [...new Set([...state.keepers, ...placed.keepers])],
                        locks: []
                    }),
                    keeperEdits: [...new Set([...(state.keeperEdits ?? []), ...placed.keepers])]
                };

                return placed.colours.reduce(
                    (current, colour, team) => (isDefined(colour) && team < teams.length ? setColour(current, team, colour) : current),
                    next
                );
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
            readonly outcome: Effect.Success<ReturnType<typeof placePaste>>;
        }) {
            if (outcome._tag === 'placed') {
                yield* showEditor({ user, sessionId, messageId, notes: outcome.notes });

                return;
            }

            const view = yield* loadView(user, sessionId);
            const screen = questionScreen(user, outcome.paste, { sessionId, version: view.row.version, page: 0 });
            yield* showTeams(user, messageId, { sessionId, screen: screen ?? editorScreen(user, view), draft: { paste: outcome.paste } });
        });

        const typedInput = Effect.fn('TeamEntryService.typedInput')(function* (user: MenuUserInterface, row: TypedTeams, text: string) {
            const { draft } = row;
            const { sessionId } = draft;
            const view = yield* loadView(user, sessionId);
            const named = draft.step === 'guest' && !text.includes('\n');
            if (named && draft.host === 'n' && (yield* joinTyped(user, sessionId, text.trim()))) {
                return true;
            }

            if (named) {
                const hostPersonId = playersOf(view.row.state).find(id => id === draft.host) ?? null;
                const name = text.slice(0, 40);
                if (yield* addTypedGuests({ user, row, guest: { hostPersonId, count: 1, name } })) {
                    yield* showEditor({
                        user,
                        sessionId,
                        messageId: null,
                        notes: [teamsText(user.locale, 'guestsAdded', { names: escapeHtml(name) })]
                    });
                }

                return true;
            }

            const typed = hostWithGuests.exec(text.trim());
            const host = view.inputs.members.find(member => !member.isGuest && isSameName(member.displayName, typed?.groups?.name ?? ''));

            if (isDefined(typed) && isDefined(host)) {
                const count = Number(typed.groups?.count);
                const guest = { hostPersonId: host.personId, count, name: null };
                if (yield* addTypedGuests({ user, row, guest })) {
                    const names = escapeHtml(`${host.displayName} +${count}`);
                    yield* showEditor({ user, sessionId, messageId: null, notes: [teamsText(user.locale, 'guestsAdded', { names })] });
                }

                return true;
            }

            const teams = text.includes('\n') ? yield* lineupPasteService.parse(text, user.timezone) : null;

            if (!isDefined(teams)) {
                return false;
            }

            const paste = yield* lineupPasteService.resolve(user.communityId, sessionId, teams);
            const question = questionScreen(user, paste, { sessionId, version: view.row.version, page: 0 });
            if (isDefined(question)) {
                yield* showTeams(user, null, { sessionId, screen: question, draft: { paste } });

                return true;
            }

            const outcome = yield* db.transaction(() =>
                Effect.gen(function* () {
                    if (!(yield* claimTyped(user, row))) {
                        return null;
                    }

                    const placed = yield* placePaste({ user, sessionId, paste, addUnknown: null });
                    if (placed._tag === 'placed') {
                        yield* saveReceipt(row);
                    }

                    return placed;
                })
            );
            if (isDefined(outcome)) {
                yield* showPasted({ user, sessionId, messageId: null, outcome });
            }

            return true;
        });

        const handleTeamsInput = (user: MenuUserInterface, row: TypedTeams, text: string) =>
            typedInput(user, row, text).pipe(
                Effect.catchTag('ActionFailedError', error => {
                    if (error.failure.code === 'draft_unreadable') {
                        return offerRebuild(user, null, error).pipe(Effect.as(true));
                    }
                    const { sessionId } = row.draft;
                    return showEditor({ user, sessionId, messageId: null, notes: [failureText(user.locale, error.failure).text] }).pipe(
                        Effect.as(true)
                    );
                })
            );

        return { handleTeamsInput, placePaste, showPasted };
    })
}) {
    static readonly layer = Layer.effect(TeamEntryService, TeamEntryService.make);
}
