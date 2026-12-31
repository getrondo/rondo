import type { AliasType } from '../../person/type/alias.type.ts';
import type { ResolvedMemberInterface } from '../interface/resolved-member.interface.ts';

export const aliasResolution = ({ resolution }: AliasType): ResolvedMemberInterface['resolvedBy'] => {
    switch (resolution) {
        case 'confirmed': {
            return 'alias';
        }
        case 'vote': {
            return 'vote';
        }
        case 'guest':
        case 'suggested':
        case 'ignored':
        case 'unresolved': {
            return 'guest';
        }
        default: {
            resolution satisfies never;
            return 'guest';
        }
    }
};
