import { landing } from '../landing/constant/landing.constant.ts';

import type { MetadataRoute } from 'next';

const searchAgents = ['*', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot'];

export default function robots(): MetadataRoute.Robots {
    return {
        rules: { userAgent: searchAgents, allow: '/', disallow: '/api/' },
        sitemap: new URL('/sitemap.xml', landing.url).href
    };
}
