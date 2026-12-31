import { normalizeAlias } from '../../@generic/util/normalize-alias.util.ts';

export const isSameName = (left: string, right: string): boolean => normalizeAlias(left) === normalizeAlias(right);
