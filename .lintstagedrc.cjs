const quoteFileNames = fileNames => fileNames.map(fileName => JSON.stringify(fileName)).join(' ');

module.exports = {
    '*': fileNames => {
        const scriptFileNames = fileNames.filter(fileName => /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(fileName));
        const lintCommands =
            scriptFileNames.length > 0
                ? [
                      `bun lint --no-script --type-aware --fix --deny-warnings --no-error-on-unmatched-pattern ${quoteFileNames(scriptFileNames)}`,
                      `effect-tsgo --tsrs-lint oxlint --config .oxlintrc.effect.json --type-aware --fix --deny-warnings --no-error-on-unmatched-pattern ${quoteFileNames(scriptFileNames)}`
                  ]
                : [];

        return [...lintCommands, `bun fmt --no-script --no-error-on-unmatched-pattern ${quoteFileNames(fileNames)}`];
    }
};
