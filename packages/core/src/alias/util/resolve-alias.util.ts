import * as Option from 'effect/Option';

import { aliasResolution } from './alias-resolution.util.ts';

import type { DirectoryInterface } from '../interface/directory.interface.ts';
import type { ResolvedMemberInterface } from '../interface/resolved-member.interface.ts';

export const resolveAlias = (aliasNorm: string, directory: DirectoryInterface): Option.Option<ResolvedMemberInterface> =>
    Option.fromNullishOr(directory.aliasByNorm.get(aliasNorm)).pipe(
        Option.map(alias => ({ personId: alias.personId, aliasId: alias.id, resolvedBy: aliasResolution(alias) }))
    );
