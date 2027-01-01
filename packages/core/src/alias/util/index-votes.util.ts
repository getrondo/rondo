import { isDefined } from '@rnw-community/shared';

import { cumulative } from './cumulative.util.ts';
import { hasVoted } from './has-voted.util.ts';
import { makeCache } from './make-cache.util.ts';

import type { SquadInterface } from '../interface/squad.interface.ts';
import type { VoteEvidenceInterface } from '../interface/vote-evidence.interface.ts';
import type { VoteRangeInterface } from '../interface/vote-range.interface.ts';
import type { AliasIdType, PersonIdType } from '@rondo/contracts';

export const indexVotes = (evidence: VoteEvidenceInterface) => {
    const squads = evidence.squads.filter(({ yes }) => isDefined(yes)).toSorted((left, right) => left.date.localeCompare(right.date));
    const presenceOf = makeCache((aliasId: AliasIdType) => {
        const present = new Set((evidence.timelines.get(aliasId) ?? []).map(({ sessionId }) => sessionId));

        return cumulative(squads.map(({ sessionId }) => present.has(sessionId)));
    });
    const rivalsOf = makeCache((personId: PersonIdType) =>
        [...evidence.timelines].map(([aliasId, timeline]) => {
            const shared = new Set(timeline.filter(({ yes }) => yes?.has(personId) === true).map(({ sessionId }) => sessionId));

            return { aliasId, presence: presenceOf(aliasId), shared: cumulative(squads.map(({ sessionId }) => shared.has(sessionId))) };
        })
    );

    return {
        evidence,
        yesOf: makeCache((personId: PersonIdType) => hasVoted(squads, personId)),
        rivalsOf,
        windowOf: (games: readonly SquadInterface[]): VoteRangeInterface => {
            const from = games[0]?.date ?? '';
            const to = games.at(-1)?.date ?? '';
            const first = squads.findIndex(({ date }) => date >= from);
            const after = squads.findIndex(({ date }) => date > to);

            return { start: first === -1 ? squads.length : first, end: after === -1 ? squads.length : after };
        }
    };
};
