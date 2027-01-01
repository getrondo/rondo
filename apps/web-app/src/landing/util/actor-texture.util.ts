import { isDefined } from '@rnw-community/shared';
import { CanvasTexture, SRGBColorSpace } from 'three';

export const actorTexture = (width: number, height: number, paint: (context: CanvasRenderingContext2D) => void) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (isDefined(context)) {
        paint(context);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
};
