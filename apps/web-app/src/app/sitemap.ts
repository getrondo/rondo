import { landing } from '../landing/constant/landing.constant.ts';

import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
    return [{ url: landing.url, alternates: { languages: landing.metadata.alternates.languages } }];
}
