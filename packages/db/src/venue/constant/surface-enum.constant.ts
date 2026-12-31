import { SurfaceEnum } from '../enum/surface.enum.ts';

import { venueSchema } from './venue-schema.constant.ts';

export const surfaceEnum = venueSchema.enum('surface', SurfaceEnum);
