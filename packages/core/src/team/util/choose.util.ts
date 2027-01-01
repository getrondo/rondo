import { isDefined } from '@rnw-community/shared';

import type { PersonIdType, PasteSchema } from '@rondo/contracts';

export const choose = (paste: typeof PasteSchema.Type, index: number, personId: PersonIdType | null): typeof PasteSchema.Type => {
    let position = -1;

    return {
        revision: paste.revision + 1,
        teams: paste.teams.map(team => ({
            colour: team.colour,
            members: team.members.flatMap(member => {
                position += 1;

                if (position !== index) {
                    return [member];
                }

                return isDefined(personId) ? [{ ...member, personId, candidates: [] }] : [];
            })
        }))
    };
};
