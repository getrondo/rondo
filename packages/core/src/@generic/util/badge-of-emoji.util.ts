import { badges } from '../constant/badges.constant.ts';

import type { BadgeInterface } from '../interface/badge.interface.ts';

export const badgeOfEmoji = (emoji: string): BadgeInterface | undefined =>
    badges.find(entry => entry.badge === emoji || entry.aliases.includes(emoji) || `${entry.badge}️` === emoji);
