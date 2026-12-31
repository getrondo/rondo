import type { BadgeColourEnum } from '@rondo/contracts';

export interface BadgeInterface {
    readonly colour: `${BadgeColourEnum}`;
    readonly badge: string;
    readonly aliases: readonly string[];
}
