import { teamsText } from './teams-text.util.ts';

import type { LocaleEnum } from '@rondo/contracts';
import type { PlannedDeliveryInterface } from '@rondo/core';

type Destination = Pick<PlannedDeliveryInterface, 'chatId' | 'title'>;

export const whereOf = (locale: LocaleEnum, deliveries: readonly Destination[], form: 'to' | 'at'): string =>
    new Intl.ListFormat(locale).format(
        deliveries.map(delivery =>
            delivery.chatId > 0n
                ? teamsText(locale, form === 'to' ? 'toMe' : 'atMe')
                : teamsText(locale, form === 'to' ? 'toGroup' : 'inGroup', { title: delivery.title ?? '' })
        )
    );
