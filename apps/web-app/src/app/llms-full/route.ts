import { landing } from '../../landing/constant/landing.constant.ts';
import { discoveryDocument } from '../../landing/util/discovery-document.util.ts';

export function GET() {
    return discoveryDocument(landing.questions.map(({ question, answer }) => `## ${question}\n\n${answer}`).join('\n\n'));
}
