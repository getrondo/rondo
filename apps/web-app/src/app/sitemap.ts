import { LocaleEnum } from '@rondo/contracts';

import { landingLanguages } from '../landing/constant/landing-languages.constant.ts';

import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
    return Object.values(LocaleEnum).map(locale => ({ url: landingLanguages[locale], alternates: { languages: landingLanguages } }));
}
