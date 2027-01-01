import { landing } from '../../landing/constant/landing.constant.ts';
import { discoveryDocument } from '../../landing/util/discovery-document.util.ts';

export function GET() {
    return discoveryDocument(`${landing.invitation}\n\n## Про бота\n\n- [Запитання та відповіді](${landing.url}llms-full.txt)`);
}
