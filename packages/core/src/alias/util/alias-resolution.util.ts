import { EntryResolutionEnum } from '@rondo/db';

import type { AliasType } from '../../person/type/alias.type.ts';
import type { AliasResolutionEnum } from '@rondo/contracts';

const resolutions: Readonly<Record<AliasResolutionEnum, EntryResolutionEnum>> = {
    confirmed: EntryResolutionEnum.ALIAS,
    vote: EntryResolutionEnum.VOTE,
    guest: EntryResolutionEnum.GUEST,
    suggested: EntryResolutionEnum.GUEST,
    ignored: EntryResolutionEnum.GUEST,
    unresolved: EntryResolutionEnum.GUEST
};

export const aliasResolution = ({ resolution }: AliasType): EntryResolutionEnum => resolutions[resolution];
