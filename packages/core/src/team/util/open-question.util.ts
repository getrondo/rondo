import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import type { PasteSchema } from '@rondo/contracts';

export const openQuestion = (paste: typeof PasteSchema.Type) => {
    const members = paste.teams.flatMap(team => team.members);
    const ambiguous = members.findIndex(member => !isDefined(member.personId) && isNotEmptyArray(member.candidates));
    const unknown = members.filter(member => !isDefined(member.personId) && !isNotEmptyArray(member.candidates) && !member.isGuest);

    return { ambiguous, unknown: unknown.map(member => member.name) };
};
