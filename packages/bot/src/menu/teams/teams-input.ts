import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { AwaitingEnum, type DraftStateSchema, type PasteSchema } from '@rondo/contracts';
import {
    SignupService,
    badgeOfColour,
    choose,
    isSameName,
    openQuestion,
    playersOf,
    setColour,
    teamIndexOf,
    withChange,
    movePlayers,
    LineupPasteService,
    TeamDraftService
} from '@rondo/core';
import { DbService, type adminState } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { DialogService } from '../../dialog/service/dialog.service.ts';
import { failureText } from '../failure-text';

import { teamsData, type TeamsTap } from './teams-callback';
import { editorScreen } from './teams-editor.screen';
import { joinTyped } from './teams-join';
import { teamsText } from './teams-text';
import { actorOf, decodePaste, decodeTeamsDraft, loadView, showTeams } from './teams-view';

import type { MenuUser, Screen } from '../screen.interface';

const hostWithGuests = /^(?<name>[^\n+]*[^\s+])\s*\+\s*(?<count>[1-9])$/u;

const changeLatest = Effect.fn('Bot.changeLatestDraft')(function* (
    user: MenuUser,
    sessionId: string,
    transform: (state: typeof DraftStateSchema.Type) => typeof DraftStateSchema.Type
) {
    const teamDraftService = yield* TeamDraftService;

    const row = yield* teamDraftService.load(sessionId).pipe(Effect.flatMap(Effect.fromOption), Effect.orDie);

    return yield* teamDraftService.change(
        { sessionId, version: row.version, key: `${user.tgUserId}:typed:${row.version}`, actorPersonId: yield* actorOf(user) },
        state => Effect.succeed(transform(state))
    );
});

const showEditor = Effect.fn('Bot.teamsEditorAfterInput')(function* (
    user: MenuUser,
    sessionId: string,
    messageId: number | null,
    notes: readonly string[]
) {
    const view = yield* loadView(user, sessionId, { notes });
    yield* showTeams(user, messageId, { sessionId, screen: editorScreen(user, view) });
});

const addTypedGuests = Effect.fn('Bot.addTypedGuests')(
    function* (user: MenuUser, sessionId: string, revision: number, guest: Parameters<SignupService['Service']['addGuests']>[1]) {
        const dialogService = yield* DialogService;

        const teamDraftService = yield* TeamDraftService;
        const signupService = yield* SignupService;

        const claimed = yield* dialogService.consume(user.tgUserId, revision, user.now);
        if (Option.isNone(claimed)) {
            return false;
        }

        // Lock the draft before the roster, in the same order as a guest button
        yield* teamDraftService.lockedVersion(sessionId);
        const change = { communityId: user.communityId, sessionId, actorPersonId: yield* actorOf(user) };
        const added = yield* signupService.addGuests(change, guest);
        const seated = added.filter(entry => entry.status === 'in').map(entry => entry.personId);
        yield* changeLatest(user, sessionId, state => {
            const hostTeam = isDefined(guest.hostPersonId) ? teamIndexOf(state, guest.hostPersonId) : -1;
            const sizes = state.teams.map(members => members.length);
            const team = hostTeam >= 0 ? hostTeam : sizes.indexOf(Math.min(...sizes));

            return movePlayers(state, seated, team);
        });

        return true;
    },
    work =>
        Effect.gen(function* () {
            const db = yield* DbService;
            return yield* db.transaction(() => work);
        })
);

const questionScreen = (
    user: MenuUser,
    paste: typeof PasteSchema.Type,
    base: { readonly sessionId: string; readonly version: number; readonly page: number }
): Screen | null => {
    const { ambiguous, unknown } = openQuestion(paste);
    const member = paste.teams.flatMap(team => team.members)[ambiguous];

    if (isDefined(member)) {
        return {
            text: teamsText(user.locale, 'whoIs', { name: escapeHtml(member.name) }),
            keyboard: [
                ...member.candidates.map((candidate, index) => [
                    { text: candidate.label, callback_data: teamsData(base, 'Q', [paste.revision, ambiguous, index]) }
                ]),
                [{ text: teamsText(user.locale, 'skip'), callback_data: teamsData(base, 'Q', [paste.revision, ambiguous, 'n']) }]
            ]
        };
    }

    return isNotEmptyArray(unknown)
        ? {
              text: teamsText(user.locale, 'unknownNames', { names: escapeHtml(unknown.join(', ')) }),
              keyboard: [
                  [
                      { text: teamsText(user.locale, 'addAsGuests'), callback_data: teamsData(base, 'U', [paste.revision, 1]) },
                      { text: teamsText(user.locale, 'skip'), callback_data: teamsData(base, 'U', [paste.revision, 0]) }
                  ]
              ]
          }
        : null;
};

const placePaste = Effect.fn('Bot.placePaste')(function* (
    user: MenuUser,
    sessionId: string,
    paste: typeof PasteSchema.Type,
    addUnknown: boolean | null
) {
    const lineupPasteService = yield* LineupPasteService;

    const { ambiguous, unknown } = openQuestion(paste);

    if (ambiguous >= 0 || (isNotEmptyArray(unknown) && !isDefined(addUnknown))) {
        return { _tag: 'question' as const, paste };
    }

    const placed = yield* lineupPasteService.apply(
        { communityId: user.communityId, sessionId, actorPersonId: yield* actorOf(user) },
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
            ...(isNotEmptyArray(placed.queued) ? [teamsText(user.locale, 'queued', { names: escapeHtml(placed.queued.join(', ')) })] : []),
            ...placed.twice.map(entry =>
                teamsText(user.locale, 'twice', {
                    name: escapeHtml(entry.name),
                    badge: badgeOfColour(placed.colours[entry.team])?.badge ?? `${entry.team + 1}.`
                })
            )
        ]
    };
});

const showPasted = Effect.fn('Bot.showPasted')(function* (
    user: MenuUser,
    sessionId: string,
    messageId: number | null,
    outcome: Effect.Success<ReturnType<typeof placePaste>>
) {
    if (outcome._tag === 'placed') {
        yield* showEditor(user, sessionId, messageId, outcome.notes);

        return;
    }

    const view = yield* loadView(user, sessionId);
    const screen = questionScreen(user, outcome.paste, { sessionId, version: view.row.version, page: 0 });
    yield* showTeams(user, messageId, { sessionId, screen: screen ?? editorScreen(user, view), draft: { paste: outcome.paste } });
});

const typedInput = Effect.fn('Bot.teamsTypedInput')(function* (user: MenuUser, row: typeof adminState.$inferSelect, text: string) {
    const lineupPasteService = yield* LineupPasteService;

    const draft = decodeTeamsDraft(row.draft);

    if (Option.isNone(draft)) {
        return false;
    }

    const { sessionId } = draft.value;
    const view = yield* loadView(user, sessionId);
    const named = draft.value.step === 'guest' && !text.includes('\n');
    if (named && draft.value.host === 'n' && (yield* joinTyped(user, sessionId, text.trim()))) {
        return true;
    }

    if (named) {
        const hostPersonId = playersOf(view.row.state).find(id => id === draft.value.host) ?? null;
        const name = text.slice(0, 40);
        if (yield* addTypedGuests(user, sessionId, row.revision, { hostPersonId, count: 1, name })) {
            yield* showEditor(user, sessionId, null, [teamsText(user.locale, 'guestsAdded', { names: escapeHtml(name) })]);
        }

        return true;
    }

    const typed = hostWithGuests.exec(text.trim());
    const host = view.inputs.members.find(member => !member.isGuest && isSameName(member.displayName, typed?.groups?.name ?? ''));

    if (isDefined(typed) && isDefined(host)) {
        const count = Number(typed.groups?.count);
        if (yield* addTypedGuests(user, sessionId, row.revision, { hostPersonId: host.personId, count, name: null })) {
            const names = escapeHtml(`${host.displayName} +${count}`);
            yield* showEditor(user, sessionId, null, [teamsText(user.locale, 'guestsAdded', { names })]);
        }

        return true;
    }

    const teams = text.includes('\n') ? yield* lineupPasteService.parse(text, user.timezone) : null;

    if (!isDefined(teams)) {
        return false;
    }

    const paste = yield* lineupPasteService.resolve(user.communityId, sessionId, teams);
    const outcome = yield* placePaste(user, sessionId, paste, null);
    yield* showPasted(user, sessionId, null, outcome);

    return true;
});

export const handleTeamsInput = (user: MenuUser, row: typeof adminState.$inferSelect, text: string) =>
    typedInput(user, row, text).pipe(
        Effect.catchTag('ActionFailedError', error => {
            const sessionId = Option.getOrNull(decodeTeamsDraft(row.draft))?.sessionId ?? '';
            return showEditor(user, sessionId, null, [failureText(user.locale, error.failure).text]).pipe(Effect.as(true));
        })
    );

export const handlePasteTap = Effect.fn('Bot.handlePasteTap')(function* (user: MenuUser, tap: TeamsTap, messageId: number) {
    const dialogService = yield* DialogService;

    const teamDraftService = yield* TeamDraftService;

    const state = yield* dialogService.load(user.tgUserId, user.now);
    const draft = state.pipe(Option.flatMap(row => decodeTeamsDraft(row.draft)));
    const paste = draft.pipe(Option.flatMap(value => decodePaste(value.paste)));

    if (
        Option.isNone(state) ||
        Option.isNone(paste) ||
        Option.isNone(draft) ||
        draft.value.sessionId !== tap.sessionId ||
        state.value.messageId !== messageId
    ) {
        yield* showEditor(user, tap.sessionId, messageId, []);

        return;
    }

    const [revision, first, second] = tap.args;
    const index = Number(first);
    const member = paste.value.teams.flatMap(team => team.members)[index];

    if (revision !== String(paste.value.revision) || (tap.op === 'Q' && !isNotEmptyArray(member?.candidates))) {
        return;
    }

    const answered = tap.op === 'U' ? paste.value : choose(paste.value, index, member?.candidates[Number(second)]?.personId ?? null);
    // The answer is taken, and the paste cleared or its next question stored, in one transaction: a retried tap finds nothing to answer
    const awaiting = Object.values(AwaitingEnum).find(value => value === state.value.awaiting) ?? null;
    const withPaste = (next: typeof PasteSchema.Type | null) => ({
        ...state.value,
        awaiting,
        draft: { ...draft.value, paste: next },
        now: user.now
    });
    const db = yield* DbService;
    const outcome = yield* db.transaction(() =>
        Effect.gen(function* () {
            const claimed = yield* dialogService.replace(withPaste(null), state.value.revision);

            if (Option.isNone(claimed)) {
                return null;
            }

            // A paste answered over teams changed meanwhile applies nothing: the list is pasted again
            if ((yield* teamDraftService.lockedVersion(tap.sessionId)) !== tap.version) {
                return { _tag: 'stale' as const };
            }

            const placed = yield* placePaste(user, tap.sessionId, answered, tap.op === 'U' ? first === '1' : null);

            if (placed._tag === 'question') {
                yield* dialogService.replace(withPaste(placed.paste), claimed.value.revision);
            }

            return placed;
        })
    );

    if (outcome?._tag === 'stale') {
        yield* showEditor(user, tap.sessionId, messageId, [teamsText(user.locale, 'pasteStale')]);
    } else if (isDefined(outcome)) {
        yield* showPasted(user, tap.sessionId, messageId, outcome);
    }
});
