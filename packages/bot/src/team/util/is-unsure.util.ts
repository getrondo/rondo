import type { PlannedDeliveryType } from '../type/planned-delivery.type.ts';

export const isUnsure = (delivery: PlannedDeliveryType): boolean => delivery.stored === 'claimed' || delivery.stored === 'uncertain';
