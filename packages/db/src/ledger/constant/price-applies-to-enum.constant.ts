import { PriceAppliesToEnum } from '../enum/price-applies-to.enum.ts';

import { finance } from './finance.constant.ts';

export const priceAppliesToEnum = finance.enum('price_applies_to', PriceAppliesToEnum);
