import * as Effect from 'effect/Effect';
import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { organizerExit } from '../constant/organizer-exit.constant.ts';
import { pitchTilt } from '../provider/pitch-tilt.provider.ts';
import { chapterSpeed } from '../util/chapter-speed.util.ts';

import { pitch } from './pitch.runtime.ts';

interface MotionControls {
    readonly stage: HTMLElement;
    readonly button: HTMLButtonElement;
    readonly signal: AbortSignal;
    readonly show: (value: number) => void;
}

function playback() {
    let desired = 0;
    let progress = 0;
    let x = 0;
    let y = 0;
    let horizontal = 0;
    let vertical = 0;
    let last = 0;
    let elapsed = 0;

    const advance = (time: number) => {
        const seconds = last === 0 ? 1 / 60 : Math.max(0, Math.min((time - last) / 1000, 0.12));
        elapsed += seconds;
        const ease = 1 - Math.exp(-10 * seconds);
        const speed = chapterSpeed(progress);
        const delta = Math.min(Math.max(speed, (Math.abs(desired - progress) - 1) * 5) * seconds, Math.abs(desired - progress) * ease);
        progress += Math.sign(desired - progress) * delta;
        x += (horizontal - x) * ease;
        y += (vertical - y) * ease;
        const moving = Math.abs(desired - progress) + Math.abs(horizontal - x) + Math.abs(vertical - y) > 0.001;
        last = time;
        if (!moving) {
            progress = desired;
        }
        return { progress, x, y, elapsed, moving };
    };
    const seek = (value: number, resize: boolean) => {
        desired = value;
        if (resize || Math.abs(value - progress) > 2) {
            progress = value;
        }
    };
    const tilt = (wake: () => void) => (left: number, top: number) => {
        if (Math.abs(horizontal - left) + Math.abs(vertical - top) < 0.003) {
            return;
        }
        horizontal = left;
        vertical = top;
        wake();
    };
    return { advance, seek, tilt };
}

function loadOrganizer(signal: AbortSignal, view: ReturnType<typeof pitch>, ready: () => void) {
    const manager = new LoadingManager();
    signal.addEventListener(
        'abort',
        () => {
            manager.abort();
        },
        { once: true }
    );
    const load = Effect.tryPromise({
        try: () => new GLTFLoader(manager).loadAsync('/landing/rondo.glb'),
        catch: () => ({ _tag: 'OrganizerUnavailable' }) as const
    }).pipe(
        Effect.tap(asset =>
            Effect.sync(() => {
                view.attach(asset.scene);
                ready();
            })
        ),
        Effect.ignore
    );
    Effect.runFork(load, { signal });
}

export function pitchMotion(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, controls: MotionControls) {
    const { stage, button, signal } = controls;
    const clock = playback();
    let frame = 0;
    let visible = true;
    let lastPaint = -100;
    let lastStop = -1;
    const mascot = stage.closest('#top')?.querySelector<HTMLImageElement>('img[data-rondo-mascot]') ?? null;
    const view = pitch(canvas, context, mascot);
    let hasModel = false;
    const render = (time: number) => {
        frame = 0;
        if (signal.aborted || document.hidden || !visible) {
            return;
        }
        const { progress, x, y, elapsed, moving } = clock.advance(time);
        const animate = moving || progress >= 3 || (progress < organizerExit && hasModel);
        if (animate) {
            frame = requestAnimationFrame(render);
        }
        if (animate && !moving && time - lastPaint < 50 && progress === lastStop) {
            return;
        }
        if (lastStop !== progress) {
            controls.show(progress);
            lastStop = progress;
        }
        const live = hasModel || progress >= organizerExit;
        stage.toggleAttribute('data-live', live);
        if (!live) {
            return;
        }
        lastPaint = time;
        stage.parentElement?.style.setProperty('--pan', `${-x * 16 + Math.sin(progress * 1.2) * 6}px`);
        stage.parentElement?.style.setProperty('--rise', `${-y * 10 - progress * 3}px`);
        view.draw(progress, [x, y], elapsed);
    };
    const wake = () => {
        if (visible && !document.hidden && frame === 0) {
            frame = requestAnimationFrame(render);
        }
    };
    loadOrganizer(signal, view, () => {
        hasModel = true;
        wake();
    });
    mascot?.addEventListener('load', wake, { once: true, signal });
    const observer = new IntersectionObserver(entries => {
        visible = entries.at(-1)?.isIntersecting ?? false;
        wake();
    });
    stage.dataset.ready = '';
    observer.observe(stage.parentElement ?? stage);
    document.addEventListener('visibilitychange', wake, { signal });
    pitchTilt(button, clock.tilt(wake), signal);
    signal.addEventListener('abort', () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
        view.dispose();
        stage.parentElement?.style.removeProperty('--pan');
        stage.parentElement?.style.removeProperty('--rise');
        delete stage.dataset.ready;
        delete stage.dataset.live;
    });
    return (value: number, resize: boolean) => {
        clock.seek(value, resize);
        if (resize) {
            cancelAnimationFrame(frame);
            lastStop = -1;
            view.resize();
            render(performance.now());
        } else {
            wake();
        }
    };
}
