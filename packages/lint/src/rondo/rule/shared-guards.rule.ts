import type { Rule, ESTree } from '@oxlint/plugins';
const EQUALITY = new Set(['===', '==', '!==', '!=']);

const TYPEOF_GUARDS: Readonly<Record<string, string>> = {
    string: 'isString',
    number: 'isNumber',
    boolean: 'isBoolean',
    object: 'isObject',
    undefined: 'isDefined'
};

const isNullish = (node: ESTree.Node) =>
    (node.type === 'Literal' && node.raw === 'null') || (node.type === 'Identifier' && node.name === 'undefined');

const isLiteral = (node: ESTree.Node, value: string | number) => node.type === 'Literal' && node.value === value;

const isLength = (node: ESTree.Node) =>
    node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier' && node.property.name === 'length';

const isMember = (node: ESTree.Node, object: string, property: string) =>
    node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === object &&
    node.property.type === 'Identifier' &&
    node.property.name === property;

const getBinaryGuard = (node: ESTree.BinaryExpression) => {
    const { operator } = node;

    if (operator === 'instanceof' && node.right.type === 'Identifier' && node.right.name === 'Error') {
        return 'isError';
    }

    const { left, right } = node;
    const [subject, value] = left.type === 'Literal' ? [right, left] : [left, right];

    if (
        isLength(subject) &&
        ((EQUALITY.has(operator) && isLiteral(value, 0)) ||
            (operator === '>' && isLiteral(value, 0)) ||
            (operator === '>=' && isLiteral(value, 1)))
    ) {
        return 'isEmptyArray / isNotEmptyArray / isNotEmptyString';
    }

    if (!EQUALITY.has(operator)) {
        return null;
    }

    if (isNullish(value)) {
        return 'isDefined';
    }

    if (isLiteral(value, '')) {
        return 'isNotEmptyString / isEmptyString';
    }

    if (
        subject.type === 'UnaryExpression' &&
        subject.operator === 'typeof' &&
        value.type === 'Literal' &&
        typeof value.value === 'string'
    ) {
        const isGlobalProbe = value.value === 'undefined' && subject.argument.type === 'Identifier';

        return isGlobalProbe ? null : (TYPEOF_GUARDS[value.value] ?? null);
    }

    return null;
};

export const sharedGuardsRule: Rule = {
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Require @rnw-community/shared type guards instead of manual nullish, typeof, array, error, length and empty-string checks.'
        },
        schema: [],
        messages: { useGuard: 'Use {{guard}} from @rnw-community/shared (AGENTS.md Validation and Errors).' }
    },
    create(context) {
        const report = (node: ESTree.Node, guard: string) => context.report({ node, messageId: 'useGuard', data: { guard } });

        return {
            BinaryExpression(node) {
                const guard = getBinaryGuard(node);

                if (guard !== null) {
                    report(node, guard);
                }
            },
            CallExpression(node) {
                if (isMember(node.callee, 'Array', 'isArray')) {
                    report(node, 'isArray');
                }
            },
            UnaryExpression(node) {
                if (node.operator === '!' && isLength(node.argument)) {
                    report(node, 'isEmptyArray / isNotEmptyString');
                }
            }
        };
    }
};
