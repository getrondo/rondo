import { gameCallback } from './game-callback.util.ts';
import { groupCallback } from './group-callback.util.ts';
import { menuCallback } from './menu-callback.util.ts';
import { newGameCallback } from './new-game-callback.util.ts';
import { offerCallback } from './offer-callback.util.ts';
import { teamsCallback } from './teams-callback.util.ts';

export const parseMenuTap = (data: string) => {
    switch (data.slice(0, 2)) {
        case 'm:': {
            return menuCallback.parse(data);
        }
        case 'c:': {
            return gameCallback.parse(data);
        }
        case 'g:': {
            return groupCallback.parse(data);
        }
        case 'n:': {
            return newGameCallback.parse(data);
        }
        case 'o:': {
            return offerCallback.parse(data);
        }
        case 't:': {
            return { family: 't', tap: teamsCallback.parse(data) } as const;
        }
        default: {
            return null;
        }
    }
};
