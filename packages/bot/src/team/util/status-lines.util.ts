import { isNotEmptyArray } from '@rnw-community/shared';
import { LineupDeliveryStatusEnum } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';

import { isUnsure } from './is-unsure.util.ts';
import { queueLine } from './queue-line.util.ts';
import { teamsText } from './teams-text.util.ts';
import { whereOf } from './where-of.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';
import type { PlannedDeliveryType } from '../type/planned-delivery.type.ts';

export const statusLines = (user: MenuUserInterface, view: EditorViewInterface): string[] => {
    const after = view.after ?? { receipts: [], refused: [], isRefresh: false };
    const isOld = (delivery: PlannedDeliveryType) =>
        delivery.stored === LineupDeliveryStatusEnum.SENT && delivery.isDue && !after.refused.includes(delivery.chatId);
    const sent = view.plan.deliveries.filter(
        delivery =>
            delivery.stored === LineupDeliveryStatusEnum.SENT &&
            !isOld(delivery) &&
            !after.receipts.includes(delivery.chatId) &&
            !after.refused.includes(delivery.chatId)
    );
    const isQuiet = !after.isRefresh && view.plan.deliveries.every(delivery => !isUnsure(delivery) && delivery.stored !== 'busy');
    const where = (deliveries: readonly PlannedDeliveryType[]) => escapeHtml(whereOf(user.locale, deliveries, 'at'));

    return [
        ...queueLine(user.locale, view.waiting),
        ...view.plan.deliveries
            .filter(delivery => isUnsure(delivery))
            .map(delivery => teamsText(user.locale, 'uncertain', { where: where([delivery]) })),
        ...view.plan.deliveries
            .filter(delivery => delivery.stored === 'busy')
            .map(delivery => teamsText(user.locale, 'busy', { where: where([delivery]) })),
        ...view.plan.deliveries
            .filter(delivery => isOld(delivery))
            .map(delivery =>
                delivery.chatId > 0n
                    ? teamsText(user.locale, 'oldAtMe')
                    : teamsText(user.locale, 'oldInGroup', { title: escapeHtml(delivery.title ?? '') })
            ),
        ...(isNotEmptyArray(sent) ? [teamsText(user.locale, 'sent', { where: where(sent) })] : []),
        ...(!view.plan.deliveries.some(delivery => delivery.stored === LineupDeliveryStatusEnum.SENT) && isQuiet
            ? [teamsText(user.locale, 'quiet')]
            : [])
    ];
};
