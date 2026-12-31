import { locate } from '../../@generic/util/locate.util.ts';
import { getContextServiceCall } from '../util/get-context-service-call.util.ts';

import type { Rule } from '@oxlint/plugins';
export const effectServiceIdRule: Rule = {
    meta: {
        type: 'problem',
        docs: { description: "Require Context.Service ids to be '@rondo/<workspace>/<ClassName>'." },
        schema: [],
        messages: {
            wrongId: "Service id '{{id}}' must be '{{expected}}'.",
            wrongName: "Service id '{{id}}' must end with '/{{className}}'."
        }
    },
    create(context) {
        return {
            ClassDeclaration(node) {
                const serviceCall = getContextServiceCall(node);
                const [idNode] = serviceCall?.arguments ?? [];

                if (node.id === null || idNode?.type !== 'Literal' || typeof idNode.value !== 'string') {
                    return;
                }

                const className = node.id.name;
                const location = locate(context.filename, ['apps', 'packages'], context.cwd);
                const expected = location?.area === 'src' ? `@rondo/${location.workspace.split('/')[1]}/${className}` : null;

                if (expected !== null && idNode.value !== expected) {
                    context.report({ node: idNode, messageId: 'wrongId', data: { id: idNode.value, expected } });
                } else if (expected === null && !idNode.value.endsWith(`/${className}`)) {
                    context.report({ node: idNode, messageId: 'wrongName', data: { id: idNode.value, className } });
                }
            }
        };
    }
};
