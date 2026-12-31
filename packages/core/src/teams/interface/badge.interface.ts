import type { BadgeColourEnum } from '@rondo/contracts';
export interface Badge {
    readonly colour: `${BadgeColourEnum}`;
    readonly badge: string;
    readonly aliases: readonly string[];
}
