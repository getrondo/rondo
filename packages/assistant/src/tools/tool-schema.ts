import { ActionSchema, CalendarDateSchema, ClockTimeSchema, VenueDetailsSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const toolSchema = <SchemaType extends Schema.Codec<unknown>>(schema: SchemaType) =>
    Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schema));

export const optionalNullable = <SchemaType extends Schema.Top>(schema: SchemaType) => Schema.optional(Schema.NullOr(schema));

// The tool can supply empty labels. knownDetails drops them before proposing an action
export const venueFields = {
    shortName: optionalNullable(Schema.String.annotate({ description: 'name shown in polls' })),
    station: optionalNullable(Schema.String.annotate({ description: 'nearest station as shown in polls' })),
    address: optionalNullable(Schema.String),
    district: optionalNullable(VenueDetailsSchema.fields.district.schema.members[0]),
    indoor: optionalNullable(Schema.Boolean)
};

export const IsoDate = CalendarDateSchema.annotate({ description: 'ISO date YYYY-MM-DD' });
export const LocalTime = ClockTimeSchema.annotate({ description: 'local time HH:MM, 24h' });

// The gateway receives one flat enum. Schema.Enum would emit a titled branch per reason
export const reasonInput = Schema.Literals(Object.values(ActionSchema.cases.cancel_session.fields.reason.enums));
