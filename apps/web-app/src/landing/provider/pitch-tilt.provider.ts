import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';

const clamp = (value: number) => Math.min(1, Math.max(-1, value));

export function pitchTilt(button: HTMLButtonElement, move: (x: number, y: number) => void, signal: AbortSignal) {
    const sensor = window.DeviceOrientationEvent;
    const coarse = window.matchMedia('(pointer: coarse)');
    let centre: { beta: number; gamma: number; angle: number } | null = null;
    const read = ({ beta, gamma }: DeviceOrientationEvent) => {
        if (!isDefined(beta) || !isDefined(gamma)) {
            return;
        }
        const angle = ((isDefined(window.screen.orientation) ? window.screen.orientation.angle : 0) * Math.PI) / 180;
        if (centre?.angle !== angle || Math.abs(beta - centre.beta) > 40 || Math.abs(gamma - centre.gamma) > 40) {
            centre = { beta, gamma, angle };
        }
        const x = (gamma - centre.gamma) / 14;
        const y = (beta - centre.beta) / 14;
        move(clamp(x * Math.cos(angle) + y * Math.sin(angle)), clamp(y * Math.cos(angle) - x * Math.sin(angle)));
    };
    const listen = () => window.addEventListener('deviceorientation', read, { signal });
    window.addEventListener(
        'pointermove',
        event => {
            if (event.pointerType === 'mouse') {
                move(clamp((2 * event.clientX) / window.innerWidth - 1), clamp((2 * event.clientY) / window.innerHeight - 1));
            }
        },
        { signal, passive: true }
    );
    if (!isDefined(sensor) || !coarse.matches) {
        return;
    }
    const permission: { readonly requestPermission?: () => Promise<string> } & typeof DeviceOrientationEvent = sensor;
    const request = permission.requestPermission?.bind(sensor);
    if (!isDefined(request) || button.dataset.granted === 'true') {
        listen();
        return;
    }
    if (button.dataset.denied === 'true') {
        return;
    }
    button.hidden = false;
    button.addEventListener(
        'click',
        () => {
            button.disabled = true;
            Effect.runFork(
                Effect.tryPromise({ try: () => request(), catch: () => ({ _tag: 'TiltUnavailable' }) as const }).pipe(
                    Effect.tap(result =>
                        Effect.sync(() => {
                            if (result === 'granted' && !signal.aborted) {
                                button.dataset.granted = 'true';
                                button.hidden = true;
                                listen();
                            } else if (result === 'denied') {
                                button.dataset.denied = 'true';
                                button.hidden = true;
                            }
                        })
                    ),
                    Effect.ignore,
                    Effect.ensuring(
                        Effect.sync(() => {
                            button.disabled = false;
                        })
                    )
                ),
                { signal }
            );
        },
        { signal }
    );
    signal.addEventListener('abort', () => {
        button.hidden = true;
    });
}
