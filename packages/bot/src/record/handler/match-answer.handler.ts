import { randomUUID } from 'node:crypto';

import { isDefined } from '@rnw-community/shared';
import { winnerOfMatch, type PairType } from '@rondo/board';
import { MatchIdSchema, type EntryBodySchema } from '@rondo/contracts';
import * as Effect from 'effect/Effect';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { fieldCard } from '../screen/field-card.screen.ts';
import { matchesCard } from '../screen/matches-card.screen.ts';
import { pairsCard } from '../screen/pairs-card.screen.ts';
import { scoreCard } from '../screen/score-card.screen.ts';
import { fieldPrefix } from '../util/field-prefix.util.ts';
import { matchTurn } from '../util/match-turn.util.ts';
import { recordText } from '../util/record-text.util.ts';
import { scoreLabel } from '../util/score-label.util.ts';

import { saidNow } from './said-now.handler.ts';

import type { RecordTapInterface } from '../interface/record-tap.interface.ts';
import type { matchOperation } from '../util/match-operation.util.ts';
import type { GameViewInterface } from '@rondo/core';

type Turn = ReturnType<typeof matchTurn>;

const pairOf = ({ args, view }: RecordTapInterface, index = 0): PairType | null => {
    const [left, right] = (args[index] ?? '').split('-').map(Number);
    const valid = (team: number | undefined): team is number => view.teams.some(({ ordinal }) => ordinal === team);
    return valid(left) && valid(right) && left !== right ? [left, right] : null;
};

const openingCard = (tap: RecordTapInterface, { field, teams, position }: Turn) =>
    tap.view.teams.length === 2 ? scoreCard(tap, teams, { field, position, op: 'a' }) : matchesCard(tap.view, tap.user, { field });

const enteredScore = (args: readonly string[], teams: PairType): PairType =>
    args[0] === teams.join('-') ? [Number(args[1]), Number(args[2])] : [Number(args[2]), Number(args[1])];

const matchBody = (
    { view, args }: RecordTapInterface,
    op: string,
    { teams, field, last }: Turn
): typeof EntryBodySchema.cases.score.Type | typeof EntryBodySchema.cases.outcome.Type | null => {
    const candidate = view.record.active.get(field) ?? (view.teams.length === 2 ? last : null);
    const existing = candidate?.teams.every(team => teams.includes(team)) ? candidate : null;
    const match = { teams: existing?.teams ?? teams, field, matchId: existing?.id ?? MatchIdSchema.make(randomUUID()) };
    const scored = { kind: 'score', ...match, card: true } as const;
    const score = existing?.score;
    if (op === 's') {
        const goals = enteredScore(args, match.teams);
        return goals.every(goal => Number.isInteger(goal) && goal >= 0 && goal <= 99) ? { ...scored, goals } : null;
    }
    const winner = Number(args[1]);
    // Confirming the live leader keeps the actual goals and ends the same match
    if (isDefined(score) && winner === winnerOfMatch({ teams: match.teams, score })) {
        return { ...scored, goals: score };
    }
    return winner === 0 || match.teams.includes(winner) ? { kind: 'outcome', ...match, winner } : null;
};

const staleCard = (tap: RecordTapInterface, field: 1 | 2, op: string) => {
    const { user, args, view } = tap;
    const turn = matchTurn(view, field);
    const { last, ask } = turn;
    const pair = pairOf(tap);
    const latest = view.entries.findLast(({ body }) => (body.kind === 'score' || body.kind === 'outcome') && body.field === field);
    const conflict = (op === 'v' || op === 's') && last?.isFinal === true && pair?.every(team => last.teams.includes(team));
    if (!conflict || !isDefined(last) || !isDefined(latest) || !('matchId' in latest.body) || latest.body.matchId !== last.id) {
        return { toast: recordText(user.locale, 'changed'), screen: openingCard(tap, turn) };
    }

    const result = scoreLabel(user.locale, view, last);
    const toast = recordText(user.locale, 'recorded', { result });
    if (view.teams.length === 2) {
        return { toast, screen: openingCard(tap, turn) };
    }
    const own =
        latest.by === user.personId &&
        (op === 'v' ? winnerOfMatch(last) === Number(args[1]) : last.score?.join(':') === enteredScore(args, last.teams).join(':'));
    const pitch = fieldPrefix(user.locale, view, field);
    const note = own ? `✅ ${pitch}${result}` : toast;
    return { toast, screen: matchesCard(view, user, { field, ...(isDefined(ask) ? { freshDraw: own } : { note }) }) };
};

const removeMatch = Effect.fn('Bot.removeMatch')(function* (op: string, tap: RecordTapInterface, { field, last, position }: Turn) {
    const { view, user, args } = tap;
    const single = view.teams.length === 2;
    const target = op === 'e' ? fromShortId(args[0] ?? '', MatchIdSchema) : last?.id;
    const match = view.record.matches.find(entry => entry.id === target);
    if (!isDefined(match)) {
        const original = view.entries.find(({ body }) => 'teams' in body && body.matchId === target)?.body;
        return staleCard(tap, isDefined(original) && 'field' in original ? original.field : field, op);
    }
    const afterRequest = (current: GameViewInterface) => (single ? ('close' as const) : matchesCard(current, user, { field: match.field }));
    if (view.record.waiting.some(({ by, body }) => by === user.personId && body.kind === 'remove' && body.targetId === match.id)) {
        return { screen: afterRequest(view), toast: recordText(user.locale, 'asked') };
    }
    const {
        view: updated,
        toast,
        accepted,
        waiting
    } = yield* saidNow(tap, { kind: 'remove', targetId: match.id }, current =>
        op === 'u' ? matchTurn(current, field).position === position : current.record.matches.some(entry => entry.id === match.id)
    );
    if (!accepted) {
        return staleCard({ ...tap, view: updated }, match.field, op);
    }
    if (waiting) {
        return { toast, screen: afterRequest(updated) };
    }
    const pitch = fieldPrefix(user.locale, view, match.field);
    const note = recordText(user.locale, 'removed', { match: `${pitch}${scoreLabel(user.locale, view, match)}` });
    const number = view.record.matches.indexOf(match) + 1;
    return {
        toast: recordText(user.locale, 'removedMatch', { number }),
        screen: single
            ? ('close' as const)
            : matchesCard(updated, user, { field: match.field, note, ...(op === 'u' ? { teams: match.teams } : {}) })
    };
});

export const matchAnswer = Effect.fn('Bot.matchAnswer')(function* (
    { op, route }: NonNullable<ReturnType<typeof matchOperation>>,
    tap: RecordTapInterface
) {
    const { view, user, args } = tap;
    const token = args.at(-1) ?? '';
    const single = view.teams.length === 2;
    const field = token.startsWith('2') && view.rules.fieldCount === 2 ? 2 : 1;
    const turn = matchTurn(view, field);
    const { position } = turn;
    const isCurrent = (current: GameViewInterface) => matchTurn(current, field).position === position;
    const stale = () => staleCard(tap, field, op);

    if (route === 'open') {
        return { screen: openingCard(tap, turn) };
    }
    if (route === 'fields') {
        return { screen: fieldCard(tap, pairOf(tap, 2)) };
    }
    if (route === 'pairs') {
        return { screen: pairsCard(view, user, field) };
    }
    // Only removal identifies a match directly. Released score buttons without a position are stale
    if (op !== 'e' && token !== position) {
        return stale();
    }
    if (route === 'remove') {
        return yield* removeMatch(op, tap, turn);
    }
    if (route === 'draw') {
        const stays = Number(args[0]);
        if (!turn.ask?.teams.includes(stays)) {
            return stale();
        }
        const leaves = turn.ask.teams[0] === stays ? turn.ask.teams[1] : turn.ask.teams[0];
        const { view: updated, toast } = yield* saidNow(tap, { kind: 'leaves', matchId: turn.ask.id, team: leaves }, isCurrent);
        return { toast, screen: matchesCard(updated, user, { field }) };
    }
    const teams = pairOf(tap);
    if (!isDefined(teams)) {
        return { toast: menuText(user.locale, 'stale') };
    }
    if (route === 'select') {
        return { screen: matchesCard(view, user, { field, teams }) };
    }
    if (route === 'score') {
        return { screen: scoreCard(tap, teams, { field, position, op }) };
    }
    const body = matchBody(tap, op, { ...turn, teams });
    if (!isDefined(body)) {
        return { toast: menuText(user.locale, 'stale') };
    }
    const { view: updated, toast, accepted, waiting } = yield* saidNow(tap, body, isCurrent);
    if (!accepted) {
        return staleCard({ ...tap, view: updated }, field, op);
    }
    if (single) {
        return { toast, screen: 'close' as const };
    }
    const saved = updated.record.matches.find(match => match.id === body.matchId);
    if (!isDefined(saved) || waiting) {
        return { toast, screen: matchesCard(updated, user, { field }) };
    }
    if (matchTurn(updated, field).ask?.id === saved.id) {
        return { toast, screen: matchesCard(updated, user, { field, freshDraw: true }) };
    }
    const pitch = fieldPrefix(user.locale, view, field);
    const note = `✅ ${pitch}${scoreLabel(user.locale, updated, saved)}`;
    return { toast, screen: matchesCard(updated, user, { field, note }) };
});
