import * as Schema from 'effect/Schema';

export const CommunityIdSchema = Schema.String.annotate({ expected: 'a community id' }).pipe(Schema.brand('CommunityId'));
