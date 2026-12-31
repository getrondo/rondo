import { badges } from '../constant/badges.constant.ts';

import { badgeOfEmoji } from './badge-of-emoji.util.ts';

import type { BadgeInterface } from '../interface/badge.interface.ts';

export const badgeOfRow = (row: { readonly emoji: string | null; readonly name: string }): BadgeInterface | undefined =>
    badgeOfEmoji(row.emoji ?? '') ?? badges.find(entry => row.name.toLowerCase().includes(entry.colour));
