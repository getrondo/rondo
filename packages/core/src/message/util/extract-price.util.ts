import { PriceAppliesToEnum } from '@rondo/db';
import * as Option from 'effect/Option';

import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { pricePattern } from '../constant/price-pattern.constant.ts';

import { organizerPost } from './organizer-post.util.ts';

import type { OrganizerContextInterface } from '../interface/organizer-context.interface.ts';
import type { PriceFactInterface } from '../interface/price-fact.interface.ts';
import type { TelegramMessageType } from '../type/telegram-message.type.ts';
import type { CommunitySettingsSchema } from '@rondo/contracts';

const lineAt = (text: string, index: number): string =>
    text.slice(text.lastIndexOf('\n', index) + 1, text.includes('\n', index) ? text.indexOf('\n', index) : text.length);

export const extractPrice = (
    message: TelegramMessageType,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    { organizers, venueOf }: OrganizerContextInterface
): PriceFactInterface | undefined =>
    organizerPost(message, organizers).pipe(
        Option.flatMap(({ text, sentAt }) =>
            Option.fromNullishOr(pricePattern.exec(text)).pipe(
                Option.map((match): PriceFactInterface => {
                    const line = lineAt(text, match.index);

                    return {
                        messageId: message.id,
                        localDate: instantToLocalDate(sentAt, config.timeZone),
                        amountCents: Number(match[1]) * 100,
                        venueKey: venueOf(text),
                        appliesTo:
                            /вратар|воротар/iu.test(line) && !config.teamColors.some(color => line.includes(color.emoji))
                                ? PriceAppliesToEnum.GK
                                : PriceAppliesToEnum.FIELD
                    };
                })
            )
        ),
        Option.getOrUndefined
    );
