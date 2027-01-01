import { isDefined } from '@rnw-community/shared';

const tickMs = 250;

export const createClock = () => {
    let now = Date.now();
    return {
        read: () => now,
        subscribe: (isRunning: boolean, notify: () => void) => {
            const update = () => {
                now = Date.now();
                notify();
            };
            update();
            const timer = isRunning ? setInterval(update, tickMs) : null;
            document.addEventListener('visibilitychange', update);
            return () => {
                document.removeEventListener('visibilitychange', update);
                if (isDefined(timer)) {
                    clearInterval(timer);
                }
            };
        }
    };
};
