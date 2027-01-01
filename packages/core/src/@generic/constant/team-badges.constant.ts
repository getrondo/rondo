import { BadgeColourEnum } from '@rondo/contracts';

export const teamBadges = [
    { colour: BadgeColourEnum.RED, badge: '🔴', aliases: ['💷'] },
    { colour: BadgeColourEnum.BLUE, badge: '🔵', aliases: ['💶'] },
    { colour: BadgeColourEnum.GREEN, badge: '🟢', aliases: ['💵'] },
    { colour: BadgeColourEnum.YELLOW, badge: '🟡', aliases: ['💴'] },
    { colour: BadgeColourEnum.WHITE, badge: '⚪', aliases: ['💸'] },
    { colour: BadgeColourEnum.ORANGE, badge: '🟠', aliases: [] }
] as const;
