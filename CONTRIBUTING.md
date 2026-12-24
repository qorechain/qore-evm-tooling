# Contributing

Issues and pull requests are welcome.

## Build and test

```sh
(cd packages/hardhat-plugin && npm ci && npm test)
(cd demo/hardhat && npm ci && npm test)
(cd demo/foundry && forge test)
```

Node.js 22 or later and Foundry are needed.

## Pull requests

- Keep changes focused and add tests for behaviour changes.
- Every Solidity file starts with `// SPDX-License-Identifier: Apache-2.0`.
- Never commit keys, mnemonics or `.env` files.
- Examples must not send transactions on mainnet by default.

## Security

Do not open public issues for security problems; see [SECURITY.md](SECURITY.md).
