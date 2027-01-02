import { formatter } from '@lingui/format-po';
import { LocaleEnum } from '@rondo/contracts';

import type { LinguiConfig } from '@lingui/conf';

export default {
    locales: Object.values(LocaleEnum),
    sourceLocale: LocaleEnum.UK,
    format: formatter({ lineNumbers: false }),
    catalogs: [
        { path: 'locales/{locale}/server', include: ['src/landing/screen', 'src/landing/component/group-setup.component.tsx'] },
        {
            path: 'locales/{locale}/client',
            include: ['src/landing/hook', 'src/landing/component'],
            exclude: ['src/landing/component/group-setup.component.tsx']
        }
    ]
} satisfies LinguiConfig;
