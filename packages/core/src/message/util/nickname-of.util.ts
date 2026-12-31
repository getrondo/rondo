import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';

import { toMember } from './to-member.util.ts';

import type { CommunitySettingsSchema } from '@rondo/contracts';

export const nicknameOf = (
    raw: string,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type
): { readonly nickname: string; readonly aliasNorm: string } => {
    const member = toMember(raw, {
        selfAliases: new Set(config.selfAliases.map(normalizeAlias)),
        guestPatterns: [],
        mentions: []
    });

    return { nickname: member?.alias ?? raw, aliasNorm: member?.aliasNorm ?? normalizeAlias(raw) };
};
