import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import { DraftStateSchema } from '@rondo/contracts';
import { DbService, team, teamColor, teamDraft } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { badgeOfRow } from '../@generic/util/badge-of-row.util.ts';
import { paddedColours } from '../@generic/util/padded-colours.util.ts';
import { arranged } from '../balance/util/arranged.util.ts';
import { coloursFor } from '../balance/util/colours-for.util.ts';
import { solveColoured } from '../balance/util/solve-coloured.util.ts';
import { SquadService } from '../lineup/service/squad.service.ts';

import { initialState, pickVariant, playersOf, syncRoster, teamIndexOf, withChange } from './draft-state';
import { loadTeamInputs } from './team-inputs';

import type { SolverInputInterface } from '../balance/interface/solver-input.interface.ts';
import type { SolverPlayerInterface } from '../balance/interface/solver-player.interface.ts';
import type { TeamInputs } from './interface/team-inputs.interface';

const encodeState = Schema.encodeEffect(DraftStateSchema, { onExcessProperty: 'error' });
const decodeState = Schema.decodeUnknownOption(DraftStateSchema);

interface StoredRow {
    readonly ordinal: number;
    readonly personId: string | null;
    readonly isGk: boolean | null;
    readonly emoji: string | null;
    readonly name: string | null;
}
const playersPerTeam = 6.5;

export interface DraftRow {
    readonly sessionId: string;
    readonly communityId: string;
    readonly version: number;
    readonly state: typeof DraftStateSchema.Type;
    readonly proposedAt: Date | null;
    readonly changedAt: Date | null;
    readonly notifiedAt: Date | null;
    readonly publishedAt: Date | null;
}

interface DraftChange {
    readonly _tag: 'changed' | 'repeat' | 'stale';
    readonly row: DraftRow;
}

export const minimumPlayers = 8;

export const usualTeamCount = (players: number): number => Math.max(2, Math.min(6, Math.round(players / playersPerTeam)));

export const loadDraft = Effect.fn('Core.loadDraft')(function* (sessionId: string) {
    const db = yield* DbService;
    const [row] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, sessionId));

    if (!isDefined(row)) {
        return Option.none<DraftRow>();
    }
    return decodeState(row.state).pipe(
        Option.map((state): DraftRow => ({
            ...row,
            state: { ...state, colours: paddedColours(state.colours, state.teams.length) }
        }))
    );
});

const requireDraft = (sessionId: string) => loadDraft(sessionId).pipe(Effect.flatMap(row => Effect.fromOption(row).pipe(Effect.orDie)));

export const solverInputFor = (
    inputs: TeamInputs,
    state: typeof DraftStateSchema.Type,
    extra: Partial<SolverInputInterface> = {}
): SolverInputInterface => {
    const placed = new Set(playersOf(state));

    return {
        players: inputs.players
            .filter(player => placed.has(player.id) || !isNotEmptyArray(state.teams))
            .map((player): SolverPlayerInterface => ({
                id: player.id,
                strength: player.strength,
                uncertainty: player.uncertainty,
                isGk: state.keepers.includes(player.id),
                roles: player.roles,
                hostId: player.hostId,
                shortScore: player.shortScore
            })),
        teamCount: Math.max(2, state.teams.length),
        locks: new Map(state.locks.map(personId => [personId, teamIndexOf(state, personId)])),
        habits: inputs.habits,
        recent: inputs.recent,
        ...extra
    };
};

const solve = (inputs: TeamInputs, state: typeof DraftStateSchema.Type, extra: Partial<SolverInputInterface> = {}) =>
    solveColoured(solverInputFor(inputs, state, extra), { colours: state.colours, affinities: inputs.affinities });

// The colours of the draft, the admin's among them, stay for the same number of teams
export const coloursOf = (inputs: TeamInputs, colours: readonly string[], count: number): readonly string[] =>
    colours.length === count ? colours : coloursFor(inputs.history, count);

export const freshState = (
    inputs: TeamInputs,
    teamCount: number,
    base: typeof DraftStateSchema.Type | null = null
): typeof DraftStateSchema.Type => {
    const keepers = base?.keepers ?? inputs.members.filter(member => member.isGk).map(member => member.personId);
    const colours = coloursOf(inputs, base?.colours ?? [], teamCount);
    const start = base ?? initialState({ variants: [], reasons: [], colours, keepers });
    const proposals = solve(inputs, { ...start, colours }, { teamCount });
    const variants = proposals.map(proposal => proposal.teams);
    const reasons = proposals.map(proposal => proposal.reason);

    if (!isDefined(base)) {
        return initialState({ variants, reasons, colours, keepers });
    }

    return { ...withChange(base, { teams: variants[0] ?? base.teams, colours, pending: [] }, 0), variants, reasons };
};

export const rebalanced = (inputs: TeamInputs, state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const [best] = solve(inputs, state, { anchor: state.teams, proposals: 1 });

    return isDefined(best) ? withChange(state, { teams: best.teams, pending: [] }) : state;
};

export const shuffled = (inputs: TeamInputs, state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const current = new Set(state.teams.map(members => members.toSorted().join(',')));
    const proposals = solve(inputs, state);
    const differing = (teams: readonly (readonly string[])[]) => teams.filter(members => !current.has(members.toSorted().join(','))).length;
    const [best] = proposals.toSorted((left, right) => differing(right.teams) - differing(left.teams));

    return isDefined(best) ? withChange(state, { teams: best.teams, pending: [] }) : state;
};

export const nextVariant = (inputs: TeamInputs, state: typeof DraftStateSchema.Type): typeof DraftStateSchema.Type => {
    const picked = pickVariant(state, (Math.max(state.variant, 0) + 1) % Math.max(1, state.variants.length));
    const colours = paddedColours(state.colours, picked.teams.length);

    return picked === state || isNotEmptyArray(state.locks)
        ? picked
        : { ...picked, teams: arranged(picked.teams, { colours, affinities: inputs.affinities }) };
};

export const goalkeepersOf = (inputs: TeamInputs): string[] => inputs.members.flatMap(member => (member.isGk ? [member.personId] : []));

const storedSquad = Effect.fn('Core.storedSquad')(function* (sessionId: string) {
    const squadService = yield* SquadService;

    const db = yield* DbService;
    const teams = yield* db
        .select({ ordinal: team.ordinal, emoji: teamColor.emoji, name: teamColor.name })
        .from(team)
        .leftJoin(teamColor, eq(teamColor.id, team.colorId))
        .where(eq(team.sessionId, sessionId));
    const members = yield* squadService.forSession(sessionId);

    return [
        ...teams.map((row): StoredRow => ({ ...row, personId: null, isGk: null })),
        ...members.map((member): StoredRow => {
            const colour = teams.find(row => row.ordinal === member.ordinal);

            return {
                ordinal: member.ordinal,
                personId: member.personId,
                isGk: member.isGk,
                emoji: colour?.emoji ?? null,
                name: colour?.name ?? null
            };
        })
    ];
});

const seededState = (inputs: TeamInputs, rows: readonly StoredRow[]): typeof DraftStateSchema.Type | null => {
    const count = Math.max(0, ...rows.map(row => row.ordinal));

    if (count < 2) {
        return null;
    }

    const roster = inputs.members.map(member => member.personId);
    const playedIn = (row: StoredRow, ordinal: number | null): string[] =>
        isDefined(row.personId) && roster.includes(row.personId) && (!isDefined(ordinal) || row.ordinal === ordinal) ? [row.personId] : [];
    const colourOf = (ordinal: number): string => {
        const row = rows.find(entry => entry.ordinal === ordinal);

        return badgeOfRow({ emoji: row?.emoji ?? null, name: row?.name ?? '' })?.colour ?? '';
    };
    const teams = Array.from({ length: count }, (_team, index) => rows.flatMap(row => playedIn(row, index + 1)));
    const colours = paddedColours(
        Array.from({ length: count }, (_team, index) => colourOf(index + 1)),
        count
    );
    const keepers = rows.flatMap(row => (row.isGk === true ? playedIn(row, null) : []));
    const seeded = syncRoster(
        { ...initialState({ variants: [], reasons: [], colours, keepers }), teams, keeperEdits: teams.flat() },
        roster
    );
    const placed = isNotEmptyArray(seeded.pending) ? rebalanced(inputs, seeded) : seeded;

    return { ...placed, history: [], joined: [], left: [], variant: -1 };
};

export const createDraft = Effect.fn('Core.createDraft')(function* (
    inputs: TeamInputs,
    marks: { readonly actorPersonId: string | null; readonly proposedAt: Date | null; readonly teamCount?: number }
) {
    const db = yield* DbService;
    const stored = yield* storedSquad(inputs.game.id);
    const seeded = seededState(inputs, stored);
    const state = seeded ?? freshState(inputs, marks.teamCount ?? usualTeamCount(inputs.players.length));

    const encoded = yield* encodeState(state).pipe(Effect.orDie);
    const { id: sessionId, communityId } = inputs.game;
    const row = { sessionId, communityId, state: encoded, proposedAt: marks.proposedAt, updatedBy: marks.actorPersonId };
    const [inserted] = yield* db.insert(teamDraft).values(row).onConflictDoNothing().returning();
    if (isDefined(inserted)) {
        return { ...inserted, state };
    }

    const [existing] = yield* db.select().from(teamDraft).where(eq(teamDraft.sessionId, sessionId));
    if (isDefined(existing) && Option.isNone(decodeState(existing.state))) {
        const [repaired] = yield* db
            .update(teamDraft)
            .set({ state: encoded, version: existing.version + 1, updatedBy: marks.actorPersonId })
            .where(and(eq(teamDraft.sessionId, sessionId), eq(teamDraft.version, existing.version)))
            .returning({ version: teamDraft.version });

        if (isDefined(repaired)) {
            yield* Effect.logWarning('[teams] unreadable draft rebuilt');
        }
    }

    return yield* requireDraft(inputs.game.id);
});

const saveState = Effect.fn('Core.saveDraftState')(function* (
    row: DraftRow,
    state: typeof DraftStateSchema.Type,
    marks: { readonly actorPersonId: string | null; readonly changedAt?: Date | null }
) {
    const db = yield* DbService;
    const [saved] = yield* db
        .update(teamDraft)
        .set({
            state: yield* encodeState(state).pipe(Effect.orDie),
            version: row.version + 1,
            updatedBy: marks.actorPersonId,
            ...(isDefined(marks.changedAt) ? { changedAt: marks.changedAt } : {})
        })
        .where(and(eq(teamDraft.sessionId, row.sessionId), eq(teamDraft.version, row.version)))
        .returning({ version: teamDraft.version });

    return isDefined(saved) ? Option.some<DraftRow>({ ...row, state, version: saved.version }) : Option.none<DraftRow>();
});

export const openDraft = Effect.fn('Core.openDraft')(function* (communityId: string, sessionId: string, actorPersonId: string | null) {
    const inputs = yield* loadTeamInputs(communityId, sessionId);
    const found = yield* loadDraft(sessionId);
    const row = Option.isSome(found) ? found.value : yield* createDraft(inputs, { actorPersonId, proposedAt: null });
    const synced = syncRoster(
        row.state,
        inputs.members.map(member => member.personId),
        goalkeepersOf(inputs)
    );
    const saved = synced === row.state ? Option.fromNullishOr(row) : yield* saveState(row, synced, { actorPersonId });
    const current = Option.isSome(saved) ? saved.value : yield* requireDraft(sessionId);

    return { row: current, inputs };
});

// The draft row is held until the transaction ends: its version cannot move under the caller
export const lockedVersion = Effect.fn('Core.lockedVersion')(function* (sessionId: string) {
    const db = yield* DbService;
    const [row] = yield* db.select({ version: teamDraft.version }).from(teamDraft).where(eq(teamDraft.sessionId, sessionId)).for('update');

    return row?.version ?? null;
});

const lockedChange = Effect.fn('Core.lockedChange')(function* <Failure, Requirements>(
    tap: { readonly sessionId: string; readonly version: number; readonly key: string; readonly actorPersonId: string | null },
    transform: (state: typeof DraftStateSchema.Type) => Effect.Effect<typeof DraftStateSchema.Type, Failure, Requirements>
) {
    yield* lockedVersion(tap.sessionId);
    const row = yield* requireDraft(tap.sessionId);

    if (row.version !== tap.version) {
        const isRepeat = row.version === tap.version + 1 && row.state.lastTap === tap.key;

        return { _tag: isRepeat ? 'repeat' : 'stale', row } satisfies DraftChange;
    }

    const next = yield* transform(row.state);

    if (next === row.state) {
        return { _tag: 'changed', row } satisfies DraftChange;
    }

    const saved = yield* saveState(row, { ...next, lastTap: tap.key }, { actorPersonId: tap.actorPersonId });

    return Option.isSome(saved)
        ? ({ _tag: 'changed', row: saved.value } satisfies DraftChange)
        : ({
              _tag: 'stale',
              row: yield* requireDraft(tap.sessionId)
          } satisfies DraftChange);
});

export const changeDraft = Effect.fn('Core.changeDraft')(function* <Failure, Requirements>(
    tap: { readonly sessionId: string; readonly version: number; readonly key: string; readonly actorPersonId: string | null },
    transform: (state: typeof DraftStateSchema.Type) => Effect.Effect<typeof DraftStateSchema.Type, Failure, Requirements>
) {
    const db = yield* DbService;

    return yield* db.transaction(() => lockedChange(tap, transform));
});

export const prepareProposal = Effect.fn('Core.prepareProposal')(function* (inputs: TeamInputs, row: DraftRow) {
    const synced = syncRoster(
        row.state,
        inputs.members.map(member => member.personId),
        goalkeepersOf(inputs)
    );
    const placed = isEmptyArray(row.state.history) ? freshState(inputs, usualTeamCount(inputs.players.length)) : rebalanced(inputs, synced);
    const next = isNotEmptyArray(synced.pending) || isEmptyArray(row.state.history) ? { ...placed, joined: [], left: [] } : synced;

    if (next === row.state) {
        return row;
    }

    const saved = yield* saveState(row, next, { actorPersonId: null });

    return Option.getOrElse(saved, () => row);
});

// A squad posted by hand replaces the draft: the bot's proposal and its notes are over, old screens go stale
export const reseedDraft = Effect.fn('Core.reseedDraft')(function* (communityId: string, sessionId: string) {
    const db = yield* DbService;
    const found = yield* loadDraft(sessionId);
    const inputs = yield* loadTeamInputs(communityId, sessionId);
    const stored = yield* storedSquad(sessionId);
    const seeded = seededState(inputs, stored);

    if (Option.isNone(found) || !isDefined(seeded)) {
        return;
    }

    yield* db
        .update(teamDraft)
        .set({
            state: yield* encodeState(seeded).pipe(Effect.orDie),
            version: found.value.version + 1,
            proposedAt: null,
            publishedAt: null
        })
        .where(eq(teamDraft.sessionId, sessionId));
});

export const markRosterChanged = Effect.fn('Core.markRosterChanged')(function* (sessionId: string, now: Date) {
    const db = yield* DbService;

    yield* db.update(teamDraft).set({ changedAt: now }).where(eq(teamDraft.sessionId, sessionId));
});
