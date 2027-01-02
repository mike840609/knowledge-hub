# Contributing to Knowledge Hub

**English** | [繁體中文](CONTRIBUTING.zh-TW.md)

Contributions are welcome: bug reports, documentation fixes, tests, and feature improvements. Treat others with respect and keep discussions focused on reproducible behavior and concrete suggestions.

## Your first contribution

1. Check [open good first issues](https://github.com/mike840609/knowledge-hub/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) for available work. Examples include [moving a sample note without losing its identity](https://github.com/mike840609/knowledge-hub/issues/618) and [testing keyboard navigation in the screenshot tour](https://github.com/mike840609/knowledge-hub/issues/619). Check the issue status, comments and linked pull requests before sharing your plan. If the list is empty, a small documentation fix is welcome.
2. Fork the repository, clone your fork and create a branch from the latest upstream `main`. Follow [Getting started](docs/getting-started.md) if your change needs the app.
3. Keep the change small. Preview both language versions for a documentation change. For code, start with the test named in the issue and follow the checks below.
4. Open a pull request against `mike840609/knowledge-hub:main`. Link the issue, describe what you verified and use fictional data in examples or screenshots.

For setup questions or a workflow you would like to share, [send feedback](https://github.com/mike840609/knowledge-hub/issues/new?template=feedback.yml).

## Issues and proposals

When opening a [GitHub issue](https://github.com/mike840609/knowledge-hub/issues), include:

- The problem or use case, including expected and actual behavior.
- Reproduction steps, operating system, browser version and installation type (single-operator Compose, local development or hosted). Include the app version or commit and the Node.js version if you run it directly.
- Relevant errors and screenshots, with passwords, tokens, personal information, and private content removed.

Report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md). For substantial features or data model changes, open an issue first to discuss requirements and compatibility.

## Local development

Follow the [quick start](docs/getting-started.md), then create a feature branch in your fork. Keep the existing module boundaries: HTTP and UI adapters should access the domain through application services and follow Workspace policy and Source ownership rules.

## Development and testing

```bash
make verify            # unit tests, TypeScript, lint, and build
make test-integration  # MariaDB integration tests on an isolated database
make test-e2e          # production build and Playwright on an isolated database
# After a production build, test the signed-out Google demo without a database
npx playwright test -c tests/demo/playwright.config.ts
```

`make help` lists every command. [Local setup and verification](docs/development/local-setup.md#make-commands) has the full command list, test databases, E2E modes and reports; toolchain details ([local pnpm](docs/development/maintainers.md#local-pnpm), the [Next.js patch](docs/development/maintainers.md#nextjs-patch), the [Mermaid version](docs/development/maintainers.md#mermaid-version)) are in the [maintainer guide](docs/development/maintainers.md).

## Pull requests

1. Keep changes focused and update affected documentation. Add meaningful tests for behavior changes.
2. Run `make verify`. For database, authorization, import, or migration changes, also run `make test-integration`; for user-facing workflows, run the relevant E2E tests.
3. Describe the problem, resulting behavior, test results, and any deployment or migration considerations. Explicitly identify checks you could not complete.
4. Do not commit `.env`, credentials, database dumps, personal data, or test artifacts.

Database upgrades must account for existing data and readiness gates. Explain compatibility implications when changing public APIs or export formats.

By contributing, you confirm that you have the right to provide the content and agree to license it under this project's [MIT License](LICENSE). Retain required attribution and license notices for third-party code or assets.

## Documentation languages

English is the primary language for project documentation. Each Markdown guide has a neighboring `*.zh-TW.md` companion and reciprocal language links below its title. Update both versions when changing documented behavior. Preserve commands, identifiers, test inputs, and historical verification results during translation. Markdown files under `tests/fixtures/` are test data and are excluded from this convention.

Please follow the [community code of conduct](CODE_OF_CONDUCT.md).

[Browse good first issues](https://github.com/mike840609/knowledge-hub/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).
