import { pitchTilt } from '../provider/pitch-tilt.provider.ts';

import { pitch } from './pitch.runtime.ts';

interface MotionControls {
    readonly stage: HTMLElement;
    readonly button: HTMLButtonElement;
    readonly signal: AbortSignal;
    readonly show: (value: number) => void;
}

export function pitchMotion(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, controls: MotionControls) {
    const { stage, button, signal } = controls;
    let desired = 0;
    let progress = 0;
    let x = 0;
    let y = 0;
    let horizontal = 0;
    let vertical = 0;
    let frame = 0;
    let last = 0;
    let visible = true;
    const mascot = document.querySelector<HTMLImageElement>('img[data-rondo-mascot]');
    const view = pitch(canvas, context, mascot);
    const render = (time: number) => {
        frame = 0;
        if (signal.aborted || document.hidden || !visible) {
            return;
        }
        const seconds = last === 0 ? 1 / 60 : Math.min((time - last) / 1000, 0.12);
        const ease = 1 - Math.exp(-10 * seconds);
        const speed = progress >= 3.25 && progress <= 5 ? 0.9 : 1.65;
        const delta = Math.min(Math.max(speed, (Math.abs(desired - progress) - 1) * 5) * seconds, Math.abs(desired - progress) * ease);
        progress += Math.sign(desired - progress) * delta;
        x += (horizontal - x) * ease;
        y += (vertical - y) * ease;
        const moving = Math.abs(desired - progress) + Math.abs(horizontal - x) + Math.abs(vertical - y) > 0.001;
        last = moving ? time : 0;
        if (!moving) {
            progress = desired;
        }
        controls.show(progress);
        view.draw(progress, x, y);
        if (moving) {
            frame = requestAnimationFrame(render);
        }
    };
    const wake = () => {
        if (visible && !document.hidden && frame === 0) {
            frame = requestAnimationFrame(render);
        }
    };
    mascot?.addEventListener('load', wake, { once: true, signal });
    const observer = new IntersectionObserver(entries => {
        visible = entries.at(-1)?.isIntersecting ?? false;
        wake();
    });
    observer.observe(stage.parentElement ?? stage);
    document.addEventListener('visibilitychange', wake, { signal });
    pitchTilt(
        button,
        (left, top) => {
            horizontal = left;
            vertical = top;
            wake();
        },
        signal
    );
    signal.addEventListener('abort', () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
        view.dispose();
        delete stage.dataset.live;
    });
    return (value: number, resize: boolean) => {
        desired = value;
        if (resize || Math.abs(value - progress) > 2) {
            progress = value;
        }
        if (resize) {
            view.resize();
            controls.show(progress);
            view.draw(progress, x, y);
            stage.dataset.live = '';
        } else {
            wake();
        }
    };
}
