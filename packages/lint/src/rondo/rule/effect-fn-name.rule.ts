import { getContextServiceCall } from '../util/get-context-service-call.util.ts';

import type { Rule, ESTree } from '@oxlint/plugins';

const isEffectFnFactory = (node: ESTree.Node): node is ESTree.CallExpression =>
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'Effect' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'fn' &&
    node.arguments[0]?.type === 'Literal' &&
    typeof node.arguments[0].value === 'string';

const getHolderName = (node: ESTree.CallExpression) => {
    const { parent } = node;

    if (parent.type === 'Property' && parent.value === node && !parent.computed) {
        if (parent.key.type === 'Identifier') {
            return parent.key.name;
        }
        if (parent.key.type === 'Literal') {
            return String(parent.key.value);
        }
    }

    if (parent.type === 'VariableDeclarator' && parent.init === node && parent.id.type === 'Identifier') {
        return parent.id.name;
    }

    return null;
};

const findServiceClassName = (node: ESTree.CallExpression) => {
    for (let ancestor: ESTree.Node | null = node.parent; ancestor !== null; ancestor = ancestor.parent) {
        if ((ancestor.type === 'ClassDeclaration' || ancestor.type === 'ClassExpression') && getContextServiceCall(ancestor) !== null) {
            return ancestor.id?.name ?? null;
        }
    }

    return null;
};

export const effectFnNameRule: Rule = {
    meta: {
        type: 'suggestion',
        docs: { description: "Require Effect.fn span names inside a Context.Service to be '<ClassName>.<member>'." },
        schema: [],
        messages: { wrongName: "Effect.fn name '{{name}}' must be '{{expected}}'." }
    },
    create(context) {
        return {
            CallExpression(node) {
                if (!isEffectFnFactory(node.callee)) {
                    return;
                }

                const holderName = getHolderName(node);
                const className = holderName === null ? null : findServiceClassName(node);

                if (className === null) {
                    return;
                }

                const [nameNode] = node.callee.arguments;
                const expected = `${className}.${holderName}`;

                if (nameNode?.type === 'Literal' && typeof nameNode.value === 'string' && nameNode.value !== expected) {
                    context.report({ node: nameNode, messageId: 'wrongName', data: { name: nameNode.value, expected } });
                }
            }
        };
    }
};
