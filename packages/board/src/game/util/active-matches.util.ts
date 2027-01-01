import { isDefined } from '@rnw-community/shared';

import type { RecordedMatchInterface } from '../interface/recorded-match.interface.ts';
import type { EntryType } from '../type/entry.type.ts';
import type { FieldType } from '../type/field.type.ts';
import type { RecordedMatchType } from '../type/recorded-match.type.ts';
import type { MatchIdType } from '@rondo/contracts';

// Only starts still in the record supersede earlier unfinished matches on the same field or sharing a team
// Finishing a match changes rotation order, never its original start
export const activeMatches = (entries: readonly EntryType[], matches: readonly RecordedMatchType[], fieldCount: number) => {
    const seen = new Set<MatchIdType>();
    const ended = new Set<MatchIdType>();
    const byId = new Map(matches.map(match => [match.id, match]));
    const active = new Map<FieldType, RecordedMatchInterface>();
    for (const { body } of entries) {
        if (body.kind === 'reopen') {
            ended.delete(body.matchId);
        }
        if (body.kind === 'score' || body.kind === 'outcome') {
            ended.add(body.matchId);
        }
        if (!('teams' in body) || seen.has(body.matchId)) {
            continue;
        }
        const { field, matchId, teams } = body;
        seen.add(matchId);
        const match = byId.get(matchId);
        if (!isDefined(match)) {
            continue;
        }
        for (const [pitch, prior] of active) {
            // A disabled field cannot block undo of a match that had already ended when that field started
            if (field > fieldCount && ended.has(prior.id)) {
                continue;
            }
            if (pitch === field || teams.some(team => prior.teams.includes(team))) {
                active.delete(pitch);
            }
        }
        if (field <= fieldCount && !match.isFinal) {
            active.set(field, match);
        }
    }
    return active;
};
