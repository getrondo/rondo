export interface TypedInputInterface {
    readonly text: string | null;
    readonly location: { readonly lat: number; readonly lng: number } | null;
}
