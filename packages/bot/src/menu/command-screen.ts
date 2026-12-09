import { gamesScreen } from './games.screen';
import { homeScreen, startScreen } from './home.screen';
import { paymentsHomeScreen } from './pay/board.screens';

import type { MenuUser } from './screen.interface';

export const commandScreen = (user: MenuUser, command: string, firstName: string) => {
    if (command === 'games') {
        return gamesScreen(user);
    }

    if (command === 'pay') {
        return paymentsHomeScreen(user);
    }

    return command === 'start' || command === 'help' ? startScreen(user, firstName) : homeScreen(user);
};
