import * as Effect from 'effect/Effect';
import QRCode from 'qrcode';

// Drawn here, never by an external service: the code carries the IBAN
export const sepaQrPng = (payload: string) =>
    Effect.tryPromise(() => QRCode.toBuffer(payload, { errorCorrectionLevel: 'M', type: 'png', margin: 2, width: 512 })).pipe(Effect.orDie);
