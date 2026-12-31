interface ButtonLook {
    readonly text: string;
    readonly style?: 'primary';
}

export type ChatButton = (ButtonLook & { readonly callback_data: string }) | (ButtonLook & { readonly url: string });
