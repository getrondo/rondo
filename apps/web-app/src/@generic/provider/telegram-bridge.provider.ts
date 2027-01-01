import { isDefined } from '@rnw-community/shared';
declare global {
    interface Window {
        readonly TelegramWebviewProxy?: { readonly postEvent: (name: string, data: string) => void };
    }
}

const tell = (name: string, data: Readonly<Record<string, unknown>> = {}) => {
    if (isDefined(window.TelegramWebviewProxy)) {
        window.TelegramWebviewProxy.postEvent(name, JSON.stringify(data));
    } else if (window.parent !== window) {
        window.parent.postMessage(JSON.stringify({ eventType: name, eventData: data }), 'https://web.telegram.org');
    }
};

const openFully = (colour: string) => {
    tell('web_app_ready');
    tell('web_app_expand');
    tell('web_app_set_header_color', { color: colour });
    tell('web_app_set_background_color', { color: colour });
    tell('web_app_set_bottom_bar_color', { color: colour });
    // A swipe down on a goal button must not close the board
    tell('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
};

const closeBoard = () => tell('web_app_close');

const feel = (kind: 'goal' | 'signal' | 'light') => {
    tell(
        'web_app_trigger_haptic_feedback',
        kind === 'signal'
            ? { type: 'notification', notification_type: 'warning' }
            : { type: 'impact', impact_style: kind === 'goal' ? 'heavy' : 'light' }
    );
};

export const telegramBridge = { openFully, closeBoard, feel };
