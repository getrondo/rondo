import { expect, it } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import * as Effect from 'effect/Effect';

import { messages as client } from '../../locales/uk/client.ts';
import { messages as server } from '../../locales/uk/server.ts';
import { GET as fullDocument } from '../../src/app/llms-full/route.ts';
import { GET as indexDocument } from '../../src/app/llms/route.ts';
import manifest from '../../src/app/manifest.ts';
import robots from '../../src/app/robots.ts';
import sitemap from '../../src/app/sitemap.ts';
import { landing } from '../../src/landing/constant/landing.constant.ts';
import { landingContent } from '../../src/landing/util/landing-content.util.ts';
import { landingManifest } from '../../src/landing/util/landing-manifest.util.ts';

it('keeps interactive messages out of the server catalog', () => {
    expect(Object.keys(client).filter(id => Object.hasOwn(server, id))).toStrictEqual([]);
});

it('lists the three public landing pages and uses each canonical URL for sharing and installation', () => {
    const { alternates, description } = landing.metadata;
    const home = alternates.canonical;
    expect(home).toBe('https://rondo.im/');
    const languages = { uk: home, en: 'https://rondo.im/en', de: 'https://rondo.im/de', 'x-default': home };
    const pages = Object.values(LocaleEnum).map(locale => ({ url: languages[locale], alternates: { languages } }));
    expect(sitemap()).toStrictEqual(pages);
    for (const locale of Object.values(LocaleEnum)) {
        const page = landingContent(locale);
        expect(page.metadata.alternates).toStrictEqual({ canonical: languages[locale], languages });
        expect(landingManifest(locale)).toMatchObject({ lang: locale, start_url: new URL(languages[locale]).pathname });
        expect(page.metadata.openGraph.url).toBe(languages[locale]);
        expect(page.metadata.title.length).toBeLessThanOrEqual(60);
        expect(page.metadata.description.length).toBeLessThanOrEqual(160);
        const faq: unknown = JSON.parse(page.jsonLd);
        expect(faq).toMatchObject({ inLanguage: locale, url: languages[locale] });
        expect(page.questions).toHaveLength(11);
        for (const { question, answer } of page.questions) {
            expect(page.jsonLd).toContain(question);
            expect(page.jsonLd).toContain(answer);
        }
    }
    expect(robots()).toMatchObject({ sitemap: new URL('/sitemap.xml', home).href, rules: { disallow: '/api/' } });
    expect(manifest()).toMatchObject({ name: 'Rondo | Футбол у Telegram', start_url: new URL(home).pathname, lang: 'uk', description });
});

it('translates all FAQ entries into English and German', () => {
    for (const locale of [LocaleEnum.EN, LocaleEnum.DE]) {
        for (const { question, answer } of landingContent(locale).questions) {
            expect(question + answer).not.toMatch(/\p{Script=Cyrillic}/u);
        }
    }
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
        expect(summary).toContain('[English](https://rondo.im/en)');
        expect(summary).toContain('[Deutsch](https://rondo.im/de)');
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
