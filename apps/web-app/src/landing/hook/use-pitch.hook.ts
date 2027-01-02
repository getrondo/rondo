import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import { useLayoutEffect, useRef } from 'react';

import { matchChapter } from '../util/match-chapter.util.ts';
import { snapProgress } from '../util/snap-progress.util.ts';

import { usePhoneWords } from './use-phone-words.hook.ts';

type Draw = (progress: number, resize: boolean) => void;

// A scroll event only reads scrollY. Safari can deliver it between layout and paint
function storyPosition(story: HTMLElement, anchor: HTMLElement, last: number) {
    let top = 0;
    let distance = 0;
    let end = 0;
    return (resize: boolean) => {
        if (resize) {
            const bounds = story.getBoundingClientRect();
            top = bounds.top + window.scrollY;
            distance = anchor.offsetTop;
            end = bounds.height - (story.firstElementChild?.clientHeight ?? 0) + 24;
        }
        const offset = window.scrollY - top;
        if (isDefined(story.dataset.leaving) !== offset > end) {
            story.toggleAttribute('data-leaving', offset > end);
        }
        return distance > 0 ? Math.max(0, Math.min(last, offset / distance)) : 0;
    };
}

function loadPitch(
    canvas: HTMLCanvasElement,
    {
        signal,
        show,
        words
    }: {
        readonly signal: AbortSignal;
        readonly show: (value: number, catchingUp?: boolean) => void;
        readonly words: ReturnType<typeof usePhoneWords>;
    },
    start: (draw: Draw) => void
) {
    const stage = canvas.parentElement;
    const button = stage?.querySelector('button');
    if (!isDefined(stage) || !isDefined(button)) {
        return;
    }
    const finish = () => {
        delete stage.dataset.loading;
    };
    stage.dataset.loading = '';
    signal.addEventListener('abort', finish, { once: true });
    Effect.runFork(Effect.delay(Effect.sync(finish), '12 seconds'), { signal });
    const load = Effect.tryPromise({
        try: () => import('../runtime/pitch-motion.runtime.ts'),
        catch: () => ({ _tag: 'PitchUnavailable' }) as const
    }).pipe(
        Effect.flatMap(({ pitchMotion }) =>
            Effect.try({
                try: () => {
                    if (signal.aborted) {
                        return;
                    }
                    const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
                    if (isDefined(context)) {
                        start(pitchMotion(canvas, context, { stage, button, signal, show, finish, words }));
                    } else {
                        finish();
                    }
                },
                catch: () => ({ _tag: 'RendererUnavailable' }) as const
            })
        ),
        Effect.catchTag(['PitchUnavailable', 'RendererUnavailable'], () => Effect.sync(finish))
    );
    Effect.runFork(load, { signal });
}

function framePitch(story: HTMLElement, position: number) {
    const wide = Math.max(0, 1 - Math.abs(position - 3) * 1.6, 0.77 - Math.abs(position - 2) * 1.5, position - 5);
    const focus = Math.max(0, 1 - Math.abs(position - 4) * 1.8);
    story.style.setProperty('--save', String(focus));
    story.style.setProperty('--wide', String(wide));
    const lift = Math.min(1, position) * Math.max(Math.min(1, 5 - position), position - 5);
    story.style.setProperty('--lift', `${-lift * 6}svh`);
}

function showChapter(story: HTMLElement, scenes: NodeListOf<HTMLElement>, live: () => boolean) {
    return (value: number, catchingUp = false) => {
        const step = matchChapter(value);
        const current = String(step);
        const position = live() ? value : step;
        framePitch(story, position);
        if (story.dataset.now !== current) {
            // Keep the entry animation decision for the lifetime of this caption
            story.toggleAttribute('data-seeking', catchingUp);
            story.dataset.now = current;
            for (const scene of scenes) {
                scene.toggleAttribute('data-active', scene.dataset.scene === current);
            }
        }
    };
}

export function usePitch() {
    const words = usePhoneWords();
    const ref = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
        const lifetime = new AbortController();
        const canvas = ref.current;
        const story = canvas?.closest<HTMLElement>('[data-story]');
        const toggle = story?.querySelector<HTMLInputElement>('[data-motion]');
        const anchor = story?.querySelector<HTMLElement>('#match');
        if (!isDefined(canvas) || !isDefined(story) || !isDefined(toggle) || !isDefined(anchor)) {
            return () => lifetime.abort();
        }
        const { signal } = lifetime;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        const coarse = window.matchMedia('(pointer: coarse)');
        const scenes = story.querySelectorAll<HTMLElement>('[data-scene]');
        let motion = new AbortController();
        let draw: Draw | null = null;
        const show = showChapter(story, scenes, () => isDefined(draw));
        const readPosition = storyPosition(story, anchor, scenes.length - 1);
        const sync = (resize: boolean) => {
            const position = readPosition(resize);
            const value = coarse.matches ? snapProgress(position) : position;
            if (isDefined(draw)) {
                draw(value, resize);
            } else {
                show(value);
            }
        };
        const reset = () => {
            motion.abort();
            draw = null;
            motion = new AbortController();
            sync(true);
            if (!reduced.matches && toggle.checked) {
                loadPitch(canvas, { signal: motion.signal, show, words }, next => {
                    draw = next;
                    sync(true);
                });
            }
        };
        const observer = new ResizeObserver(() => sync(true));
        observer.observe(canvas);
        observer.observe(story);
        canvas.addEventListener(
            'webglcontextlost',
            event => {
                event.preventDefault();
                motion.abort();
                draw = null;
                sync(true);
            },
            { signal }
        );
        canvas.addEventListener('webglcontextrestored', reset, { signal });
        window.addEventListener('scroll', () => sync(false), { passive: true, signal });
        // #match plays the opening pass from the mascot to the poll. Other anchors jump
        window.addEventListener('hashchange', () => sync(window.location.hash !== '#match'), { signal });
        toggle.addEventListener('change', reset, { signal });
        reduced.addEventListener('change', reset, { signal });
        // Hydration changes the story height. Restore only a fragment the visitor hasn't scrolled away from
        const target = document.querySelector<HTMLElement>(`[id="${CSS.escape(window.location.hash.slice(1))}"]`);
        const margin = isDefined(target) ? Number(getComputedStyle(target).scrollMarginTop.replace('px', '')) : 0;
        const aligned = isDefined(target) && Math.abs(target.getBoundingClientRect().top - margin) < 2;
        reset();
        if (aligned) {
            target.scrollIntoView();
            sync(true);
        }
        return () => {
            observer.disconnect();
            lifetime.abort();
            motion.abort();
        };
    }, [words]);
    return ref;
}
