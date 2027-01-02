import { isDefined, isEmptyArray, isNotEmptyArray, isNumber } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { goalProgress } from '../constant/goal-progress.constant.ts';
import { organizerExit } from '../constant/organizer-exit.constant.ts';
import { pitchTilt } from '../provider/pitch-tilt.provider.ts';
import { prepareShaders } from '../task/prepare-shaders.task.ts';
import { phoneScreen } from '../util/phone-screen.util.ts';
import { pitchPlayback } from '../util/pitch-playback.util.ts';

import { pitch } from './pitch.runtime.ts';

import type { usePhoneWords } from '../hook/use-phone-words.hook.ts';

interface MotionControls {
    readonly words: ReturnType<typeof usePhoneWords>;
    readonly stage: HTMLElement;
    readonly button: HTMLButtonElement;
    readonly signal: AbortSignal;
    readonly finish: () => void;
    readonly show: (value: number, catchingUp?: boolean) => void;
}

function loadOrganizer({ signal, finish }: MotionControls, view: ReturnType<typeof pitch>, ready: () => void) {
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
        Effect.flatMap(asset => view.attach(asset.scene)),
        Effect.andThen(Effect.sync(ready)),
        Effect.catchTag('OrganizerUnavailable', () => Effect.sync(finish))
    );
    Effect.runFork(load, { signal });
}

function showStill(stage: HTMLElement) {
    stage.parentElement?.style.removeProperty('--pan');
    stage.parentElement?.style.removeProperty('--rise');
    delete stage.dataset.live;
}

function presenter(view: ReturnType<typeof pitch>, controls: MotionControls) {
    const { stage } = controls;
    let lastStop = -1;
    let drawn = false;
    return (state: ReturnType<ReturnType<typeof pitchPlayback>['advance']>, hasModel: boolean) => {
        const { progress, x, y, elapsed, moving, awake } = state;
        const animate = moving || (awake && (progress >= 3 || (progress < organizerExit && hasModel)));
        const changed = lastStop !== progress;
        if (changed) {
            controls.show(progress, state.catchingUp);
            lastStop = progress;
        }
        const live = hasModel || progress >= organizerExit;
        if (!live) {
            if (drawn) {
                drawn = false;
                showStill(stage);
            }
            return animate;
        }
        if (moving || changed || !drawn) {
            stage.parentElement?.style.setProperty('--pan', `${-x * 16 + Math.sin(progress * 1.2) * 6}px`);
            stage.parentElement?.style.setProperty('--rise', `${-y * 10 - progress * 3}px`);
        }
        view.draw(progress, [x, y], elapsed);
        // Keep the still until the browser has had a frame to composite the full-size draw
        if (drawn) {
            if (!isDefined(stage.dataset.live)) {
                stage.dataset.live = '';
                controls.finish();
            }
        } else {
            drawn = true;
            return true;
        }
        return animate;
    };
}

export function pitchMotion(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, controls: MotionControls) {
    const { stage, button, signal } = controls;
    const clock = pitchPlayback();
    let frame = 0;
    let visible = false;
    const mascot = stage.closest('#top')?.querySelector<HTMLImageElement>('img[data-rondo-mascot]') ?? null;
    const view = pitch(canvas, context, phoneScreen(mascot, controls.words));
    const present = presenter(view, controls);
    let hasModel = false;
    let needsResize = false;
    // Poll, teams, shot trail, celebration and finally the hero
    const warmup = [1, 3, 3.75, (goalProgress + 5) / 2, 0];
    let heroPending = false;
    const render = (time: number) => {
        frame = 0;
        if (signal.aborted || document.hidden || !visible) {
            return;
        }
        if (needsResize) {
            view.resize();
            needsResize = false;
        }
        // Yield to scroll and input between uploads. The matching still stays visible
        const position = warmup.shift();
        if (isNumber(position)) {
            view.prepare(position);
            frame = requestAnimationFrame(render);
            return;
        }
        // Upload late assets and restore the full frame in the same paint
        if (heroPending && hasModel) {
            heroPending = false;
            view.prepare(0);
        }
        if (present(clock.advance(time), hasModel)) {
            frame = requestAnimationFrame(render);
        }
    };
    const wake = () => {
        if (visible && !document.hidden && frame === 0) {
            frame = requestAnimationFrame(render);
        }
    };
    const refreshHero = () => {
        heroPending = isEmptyArray(warmup);
        wake();
    };
    loadOrganizer(controls, view, () => {
        hasModel = true;
        refreshHero();
    });
    mascot?.addEventListener('load', refreshHero, { once: true, signal });
    const observer = new IntersectionObserver(entries => {
        visible = entries.at(-1)?.isIntersecting ?? false;
        wake();
    });
    const start = prepareShaders(view.compile(), () => observer.observe(stage.parentElement ?? stage));
    Effect.runFork(start, { signal });
    document.addEventListener('visibilitychange', wake, { signal });
    pitchTilt(button, clock.tilt(wake), signal);
    signal.addEventListener('abort', () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
        view.dispose();
        showStill(stage);
    });
    return (value: number, resize: boolean) => {
        if (isNotEmptyArray(warmup)) {
            controls.show(value);
        }
        clock.seek(value, resize || isNotEmptyArray(warmup) || !visible);
        if (resize) {
            cancelAnimationFrame(frame);
            needsResize = true;
            frame = requestAnimationFrame(render);
        } else {
            wake();
        }
    };
}
