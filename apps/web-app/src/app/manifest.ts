import { landing } from '../landing/constant/landing.constant.ts';

import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: `${landing.name} | Футбол у Telegram`,
        description: landing.metadata.description,
        lang: 'uk',
        categories: ['sports', 'social'],
        short_name: landing.name,
        start_url: '/',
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
