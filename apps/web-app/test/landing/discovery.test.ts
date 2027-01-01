import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';

import { GET as fullDocument } from '../../src/app/llms-full/route.ts';
import { GET as indexDocument } from '../../src/app/llms/route.ts';
import manifest from '../../src/app/manifest.ts';
import robots from '../../src/app/robots.ts';
import sitemap from '../../src/app/sitemap.ts';
import { landing } from '../../src/landing/constant/landing.constant.ts';

it('lists only the public page and uses its canonical URL for sharing and installation', () => {
    const { alternates, openGraph, title, description } = landing.metadata;
    const home = alternates.canonical;
    expect(home).toBe('https://rondo.im/');
    expect(sitemap()).toStrictEqual([{ url: home, alternates: { languages: { uk: home, 'x-default': home } } }]);
    expect(robots()).toMatchObject({ sitemap: new URL('/sitemap.xml', home).href, rules: { disallow: '/api/' } });
    expect(openGraph.url).toBe(home);
    expect(manifest()).toMatchObject({ start_url: new URL(home).pathname, lang: 'uk', description });
    expect(title.length).toBeLessThanOrEqual(60);
    expect(description.length).toBeLessThanOrEqual(160);
});

it.effect('publishes the visible answers as structured data and plain text', () =>
    Effect.gen(function* () {
        const index = indexDocument();
        const full = fullDocument();
        const summary = yield* Effect.promise(async () => await index.text());
        const answers = yield* Effect.promise(async () => await full.text());
        expect(index.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
        expect(summary).toContain(new URL('/llms-full.txt', landing.url).href);
        expect(summary).toContain('лише за запрошенням');
        expect(answers).toContain('лише за запрошенням');
        expect(summary).toContain(landing.invitation);
        expect(answers).toContain(landing.invitation);
        expect(answers).toMatch(/«Почати».*додай бота до групи/u);
        expect(answers).toContain(landing.posting);
        expect(answers).toContain(landing.guide);
        expect(answers).toContain('Для 3–5 команд за замовчуванням');
        expect(answers).toContain('другий гол або спливають 7 хвилин');
        expect(summary).toContain('https://t.me/rondo_vienna_bot');
        expect(answers).toContain(landing.telegram);
        expect(landing.jsonLd).not.toContain('<');
        const data: unknown = JSON.parse(landing.jsonLd);
        expect(data).toMatchObject({
            '@type': 'FAQPage',
            mainEntity: landing.questions.map(({ question, answer }) => ({
                '@type': 'Question',
                name: question,
                acceptedAnswer: { '@type': 'Answer', text: answer }
            }))
        });
        for (const { question, answer } of landing.questions) {
            expect(answers).toContain(question);
            expect(answers).toContain(answer);
        }
    })
);
