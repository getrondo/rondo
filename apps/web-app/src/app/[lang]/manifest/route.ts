import { landingManifest } from '../../../landing/util/landing-manifest.util.ts';
import { pageLocale } from '../../../landing/util/page-locale.util.ts';

export async function GET(_request: Request, { params }: RouteContext<'/[lang]/manifest'>) {
    const locale = pageLocale((await params).lang);
    return Response.json(landingManifest(locale), { headers: { 'Content-Type': 'application/manifest+json' } });
}
