import { isDefined } from '@rnw-community/shared';
import { CanvasTexture, SRGBColorSpace } from 'three';

function fibres(context: CanvasRenderingContext2D) {
    const tile = document.createElement('canvas');
    tile.width = 157;
    tile.height = 151;
    const brush = tile.getContext('2d');
    if (!isDefined(brush)) {
        return;
    }
    const grain = brush.createImageData(tile.width, tile.height);
    let seed = 37;
    for (let offset = 0; offset < grain.data.length; offset += 4) {
        seed = (seed * 16_807) % 2_147_483_647;
        const light = seed % 2 === 0 ? 255 : 0;
        grain.data[offset] = light;
        grain.data[offset + 1] = light;
        grain.data[offset + 2] = light;
        grain.data[offset + 3] = seed % 57;
    }
    brush.putImageData(grain, 0, 0);
    const pattern = context.createPattern(tile, 'repeat');
    if (isDefined(pattern)) {
        context.globalCompositeOperation = 'soft-light';
        context.fillStyle = pattern;
        context.fillRect(0, 0, context.canvas.width, context.canvas.height);
        context.globalCompositeOperation = 'source-over';
    }
}

function markings(context: CanvasRenderingContext2D) {
    context.strokeStyle = '#fff0d0';
    context.fillStyle = '#fff0d0';
    context.lineWidth = 0.045;
    context.strokeRect(-5, -3, 10, 6);
    context.beginPath();
    context.moveTo(0, -3);
    context.lineTo(0, 3);
    context.stroke();
    context.beginPath();
    context.arc(0, 0, 1, 0, 2 * Math.PI);
    context.stroke();
    for (const spot of [-3.96, 0, 3.96]) {
        context.beginPath();
        context.arc(spot, 0, 0.065, 0, 2 * Math.PI);
        context.fill();
    }
    for (const side of [-1, 1]) {
        context.save();
        context.scale(side, 1);
        context.strokeRect(3.42, -1.86, 1.58, 3.72);
        context.strokeRect(4.41, -1.15, 0.59, 2.3);
        context.beginPath();
        context.arc(3.96, 0, 0.85, Math.PI - 0.88, Math.PI + 0.88);
        context.stroke();
        for (const corner of [-1, 1]) {
            context.beginPath();
            context.arc(5, 3 * corner, 0.23, Math.PI, Math.PI + (corner * Math.PI) / 2, corner < 0);
            context.stroke();
        }
        context.restore();
    }
}

export function turf() {
    const canvas = document.createElement('canvas');
    canvas.width = 1740;
    canvas.height = 1080;
    const context = canvas.getContext('2d');
    if (isDefined(context)) {
        context.fillStyle = '#276745';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.save();
        context.translate(canvas.width / 2, canvas.height / 2);
        context.scale(150, 150);
        context.fillStyle = '#123e3370';
        for (let stripe = -6; stripe < 6; stripe += 2) {
            context.fillRect(stripe, -3.6, 1, 7.2);
        }
        markings(context);
        const edge = context.createRadialGradient(0, -0.5, 2, 0, 0, 6.7);
        edge.addColorStop(0, '#ffdc7f10');
        edge.addColorStop(0.7, '#04251c20');
        edge.addColorStop(1, '#071118b0');
        context.fillStyle = edge;
        context.fillRect(-5.8, -3.6, 11.6, 7.2);
        for (const side of [-1, 1]) {
            const glow = context.createRadialGradient(4 * side, -3, 0, 4 * side, -3, 3.5);
            glow.addColorStop(0, '#ffd67c75');
            glow.addColorStop(1, '#ffde8a00');
            context.fillStyle = glow;
            context.fillRect(-5.8, -3.6, 11.6, 7.2);
            context.fillStyle = '#041b1980';
            context.shadowColor = '#041b19';
            context.shadowBlur = 22;
            context.fillRect(5 * side, -0.95, 0.65 * side, 1.9);
            context.fillRect(4.16 * side - 0.31, -3.51, 0.62, 0.42);
            context.shadowBlur = 0;
        }
        context.restore();
        fibres(context);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}
