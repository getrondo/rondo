import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    SignupService,
    badges,
    movePlayers,
    playersOf,
    setColour,
    swapPlayers,
    syncByAdmin,
    teamIndexOf,
    toggleKeeper,
    toggleLock,
    undo,
    freshState,
    goalkeepersOf,
    nextVariant,
    rebalanced,
    shuffled,
    type TeamInputsInterface,
    TeamDraftService,
    TeamInputService
} from '@rondo/core';
import * as Effect from 'effect/Effect';

import { fromShortId } from '../../utils/from-short-id.util';

import type { MenuUser } from '../screen.interface';
import type { TeamsTap } from './teams-callback';
import type { DraftStateSchema } from '@rondo/contracts';

const guestsWith = (state: typeof DraftStateSchema.Type, inputs: TeamInputsInterface, hostId: string): string[] => {
    const team = teamIndexOf(state, hostId);

    return inputs.members
        .filter(member => member.isGuest && member.hostId === hostId && teamIndexOf(state, member.personId) === team)
        .map(member => member.personId);
};

export const hostGuestsInTeam = guestsWith;

interface ChangeContext {
    readonly user: MenuUser;
    readonly tap: TeamsTap;
    readonly inputs: TeamInputsInterface;
    readonly actorPersonId: string | null;
}

const swapOrPlace = (state: typeof DraftStateSchema.Type, first: string, second: string): typeof DraftStateSchema.Type => {
    if (state.pending.includes(first) && state.pending.includes(second)) {
        return state;
    }

    if (state.pending.includes(first)) {
        return movePlayers(state, [first], teamIndexOf(state, second));
    }

    return state.pending.includes(second) ? movePlayers(state, [second], teamIndexOf(state, first)) : swapPlayers(state, first, second);
};

const afterRoster = Effect.fn('Bot.afterRoster')(function* (
    context: ChangeContext,
    state: typeof DraftStateSchema.Type,
    place: (synced: typeof DraftStateSchema.Type, inputs: TeamInputsInterface) => typeof DraftStateSchema.Type
) {
    const teamInputService = yield* TeamInputService;
    return yield* teamInputService.load(context.user.communityId, context.tap.sessionId).pipe(
        Effect.map(inputs => ({
            ...place(
                syncByAdmin(
                    state,
                    inputs.members.map(member => member.personId),
                    goalkeepersOf(inputs)
                ),
                inputs
            )
        }))
    );
});

const rosterChange = (context: ChangeContext) => ({
    communityId: context.user.communityId,
    sessionId: context.tap.sessionId,
    actorPersonId: context.actorPersonId
});

const rosterTransform = Effect.fn('Bot.teamsRosterChange')(function* (context: ChangeContext, state: typeof DraftStateSchema.Type) {
    const signupService = yield* SignupService;

    const { tap } = context;
    const players = playersOf(state);
    const first = players[Number(tap.args[0])] ?? '';

    switch (tap.op) {
        case 'P': {
            const host = players[Number(tap.args[0])] ?? null;
            const added = yield* signupService.addGuests(rosterChange(context), {
                hostPersonId: host,
                count: Number(tap.args[1]),
                name: null,
                isOverLimit: tap.args[2] === '1'
            });
            const seated = added.filter(guest => guest.status === 'in').map(guest => guest.personId);

            return yield* afterRoster(context, state, synced => {
                const sizes = synced.teams.map(members => members.length);
                const hostTeam = isDefined(host) ? teamIndexOf(synced, host) : -1;

                return isNotEmptyArray(seated)
                    ? movePlayers(synced, seated, hostTeam >= 0 ? hostTeam : sizes.indexOf(Math.min(...sizes)))
                    : synced;
            });
        }
        case 'R':
        case 'o': {
            if (tap.op === 'o' && context.inputs.game.status === 'played') {
                yield* signupService.toggleNoShow(rosterChange(context), first);

                // A new draft records this tap even though only attendance changed
                return { ...state };
            }

            const team = teamIndexOf(state, first);
            const removed = yield* signupService.remove(rosterChange(context), {
                personId: first,
                withGuests: tap.args[1] === '1',
                isNoShow: tap.op === 'o'
            });
            const promoted = removed.promoted.map(entry => entry.personId);

            return yield* afterRoster(context, state, (synced, inputs) =>
                isNotEmptyArray(promoted) && team >= 0 ? movePlayers(synced, promoted, team) : rebalanced(inputs, synced)
            );
        }
        case 'J': {
            const personId = fromShortId(tap.args[0] ?? '');
            yield* signupService.join(rosterChange(context), isDefined(personId) ? [personId] : [], tap.args[1] === '1');

            return yield* afterRoster(context, state, (synced, inputs) => rebalanced(inputs, synced));
        }
        default: {
            return state;
        }
    }
});

const transformOf = (context: ChangeContext, state: typeof DraftStateSchema.Type) => {
    const { tap, inputs } = context;
    const players = playersOf(state);
    const at = (position: number) => players[Number(tap.args[position])];
    const first = at(0) ?? '';
    const second = at(1) ?? '';
    const number = (position: number) => Number(tap.args[position]);
    const roster = inputs.members.map(member => member.personId);

    switch (tap.op) {
        case 'w': {
            return Effect.succeed(isDefined(at(0)) && isDefined(at(1)) ? swapOrPlace(state, first, second) : state);
        }
        case 'm': {
            const guests = tap.args[2] === '1' ? guestsWith(state, inputs, first) : [];

            return Effect.succeed(isDefined(at(0)) ? movePlayers(state, [first, ...guests], number(1)) : state);
        }
        case 'l': {
            return Effect.succeed(isDefined(at(0)) ? toggleLock(state, first) : state);
        }
        case 'k': {
            return Effect.succeed(isDefined(at(0)) ? toggleKeeper(state, first) : state);
        }
        case 'u': {
            return Effect.succeed(syncByAdmin(undo(state), roster));
        }
        case 'h': {
            return Effect.succeed(shuffled(inputs, state));
        }
        case 'V': {
            const next = syncByAdmin(nextVariant(inputs, state), roster);

            return Effect.succeed(isNotEmptyArray(next.pending) ? rebalanced(inputs, next) : next);
        }
        case 'b':
        case 'A': {
            return Effect.succeed(rebalanced(inputs, state));
        }
        case 'f': {
            return Effect.succeed(freshState(inputs, state.teams.length, state));
        }
        case 'n': {
            return Effect.succeed(freshState(inputs, Math.max(2, Math.min(6, number(0))), state));
        }
        case 'C': {
            const badge = badges[number(1)];

            return Effect.succeed(isDefined(badge) ? setColour(state, number(0), badge.colour) : state);
        }
        default: {
            return rosterTransform(context, state);
        }
    }
};

export const applyChange = Effect.fn('Bot.applyChange')(function* (context: ChangeContext) {
    const teamDraftService = yield* TeamDraftService;
    return yield* teamDraftService.change(
        {
            sessionId: context.tap.sessionId,
            version: context.tap.version,
            key: `${context.user.tgUserId}:${context.tap.op}:${context.tap.args.join(':')}`,
            actorPersonId: context.actorPersonId
        },
        state => transformOf(context, state)
    );
});
