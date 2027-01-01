import { isDefined } from '@rnw-community/shared';
import * as Effect from 'effect/Effect';
import { useLayoutEffect, useRef } from 'react';

import { matchChapter } from '../util/match-chapter.util.ts';

import type { pitchMotion } from '../runtime/pitch-motion.runtime.ts';

function storyPosition(story: HTMLElement, anchor: HTMLElement, last: number) {
    const bounds = story.getBoundingClientRect();
    const distance = anchor.offsetTop;
    story.toggleAttribute('data-leaving', bounds.bottom < (story.firstElementChild?.clientHeight ?? 0) - 24);
    return distance > 0 ? Math.max(0, Math.min(last, -bounds.top / distance)) : 0;
}

function loadPitch(
    canvas: HTMLCanvasElement,
    { signal, show }: { readonly signal: AbortSignal; readonly show: (value: number) => void },
    start: (draw: ReturnType<typeof pitchMotion>) => void
) {
    const stage = canvas.parentElement;
    const button = stage?.querySelector('button');
    if (!isDefined(stage) || !isDefined(button)) {
        return;
    }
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
                        start(pitchMotion(canvas, context, { stage, button, signal, show }));
                    }
                },
                catch: () => ({ _tag: 'RendererUnavailable' }) as const
            })
        ),
        Effect.ignore
    );
    Effect.runFork(load, { signal });
}

export function usePitch() {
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
        const scenes = story.querySelectorAll<HTMLElement>('[data-scene]');
        let motion = new AbortController();
        let draw: ReturnType<typeof pitchMotion> | null = null;
        const show = (value: number) => {
            const current = String(matchChapter(value));
            if (story.dataset.now !== current) {
                story.dataset.now = current;
                for (const scene of scenes) {
                    scene.toggleAttribute('data-active', scene.dataset.scene === current);
                }
            }
        };
        const sync = (resize: boolean) => {
            const value = storyPosition(story, anchor, scenes.length - 1);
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
                loadPitch(canvas, { signal: motion.signal, show }, next => {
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
        toggle.addEventListener('change', reset, { signal });
        reduced.addEventListener('change', reset, { signal });
        reset();
        return () => {
            observer.disconnect();
            lifetime.abort();
            motion.abort();
        };
    }, []);
    return ref;
}
