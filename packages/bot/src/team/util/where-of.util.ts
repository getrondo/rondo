import { teamsText } from './teams-text.util.ts';

import type { PlannedDeliveryType } from '../type/planned-delivery.type.ts';
import type { LocaleEnum } from '@rondo/contracts';

type Destination = Pick<PlannedDeliveryType, 'chatId' | 'title'>;

export const whereOf = (locale: LocaleEnum, deliveries: readonly Destination[], form: 'to' | 'at'): string =>
    new Intl.ListFormat(locale).format(
        deliveries.map(delivery =>
            delivery.chatId > 0n
                ? teamsText(locale, form === 'to' ? 'toMe' : 'atMe')
                : teamsText(locale, form === 'to' ? 'toGroup' : 'inGroup', { title: delivery.title ?? '' })
        )
    );
