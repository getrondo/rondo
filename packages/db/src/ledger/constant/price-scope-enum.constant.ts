import { PriceScopeEnum } from '../enum/price-scope.enum.ts';

import { finance } from './finance.constant.ts';

export const priceScopeEnum = finance.enum('price_scope', PriceScopeEnum);
