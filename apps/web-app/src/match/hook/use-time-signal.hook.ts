import { useEffect, useRef } from 'react';

import { telegramBridge } from '../../@generic/provider/telegram-bridge.provider.ts';
import { timeSignal } from '../provider/time-signal.provider.ts';

const signalEnd = (wasOver: boolean, isOver: boolean, isRunning: boolean) => {
    if (!wasOver && isOver && isRunning) {
        telegramBridge.feel('signal');
        timeSignal.playSignal();
    }
};

// The time signal never ends a match. It only tells the players
export const useTimeSignal = (isOver: boolean, isRunning: boolean) => {
    const wasOver = useRef(isOver);

    useEffect(() => {
        signalEnd(wasOver.current, isOver, isRunning);
        wasOver.current = isOver;
    }, [isOver, isRunning]);
};
