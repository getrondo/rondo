import { landingContent } from './landing-content.util.ts';

import type { LocaleEnum } from '@rondo/contracts';
import type { MetadataRoute } from 'next';

const names = { uk: 'Футбол у Telegram', en: 'Football on Telegram', de: 'Fußball auf Telegram' };

export function landingManifest(locale: LocaleEnum): MetadataRoute.Manifest {
    const landing = landingContent(locale);
    return {
        name: `${landing.name} | ${names[locale]}`,
        description: landing.metadata.description,
        lang: locale,
        categories: ['sports', 'social'],
        short_name: landing.name,
        start_url: new URL(landing.url).pathname,
        display: 'standalone',
        background_color: '#211625',
        theme_color: '#211625',
        icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
    };
}
