import type { ESTree } from '@oxlint/plugins';
const isContextServiceFactory = (node: ESTree.Node) =>
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'Context' &&
    node.callee.property.type === 'Identifier' &&
    node.callee.property.name === 'Service';

export const getContextServiceCall = (classNode: ESTree.Class) => {
    const { superClass } = classNode;

    return superClass?.type === 'CallExpression' && isContextServiceFactory(superClass.callee) ? superClass : null;
};
