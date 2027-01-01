interface Button {
    readonly text: string;
    readonly callback_data?: string;
}

export interface ShownInterface {
    readonly text: string;
    readonly buttons: readonly (readonly Button[])[];
}
