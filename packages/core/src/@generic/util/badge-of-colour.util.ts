import { badges } from '../constant/badges.constant.ts';

import type { BadgeInterface } from '../interface/badge.interface.ts';

export const badgeOfColour = (colour: string | null | undefined): BadgeInterface | undefined =>
    badges.find(entry => entry.colour === colour);
