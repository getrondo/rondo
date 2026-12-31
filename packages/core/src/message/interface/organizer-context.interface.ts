export interface OrganizerContextInterface {
    readonly organizers: ReadonlySet<string>;
    readonly venueOf: (text: string) => string | undefined;
}
