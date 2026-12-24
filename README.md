# QoreChain EVM tooling

Hardhat and Foundry support for the QoreChain EVM (testnet chain id 9800, mainnet chain id 9801).

| Package | npm | What |
| --- | --- | --- |
| [`packages/hardhat-plugin`](packages/hardhat-plugin) | `@qorechain/hardhat-plugin` | Hardhat 3 plugin: network presets, per-transaction gas-cap guard, precompile helpers, `qore status` / `qore window` / `qore verify` |
| [`packages/foundry`](packages/foundry) | `@qorechain/foundry` | `foundry.toml` profile, `QoreChain.sol` test and script helpers, `qcast` (cast with the gas-cap guard) |
| [`packages/contracts`](packages/contracts) | `@qorechain/evm-contracts` | `QorePrecompiles.sol`: Solidity interfaces and a library for the QoreChain precompiles |

Also in this repository:

| Path | What |
| --- | --- |
| `scripts/qore-account.mjs` | testnet helper: create an account, register its post-quantum key, open an EVM window |
| `demo/hardhat`, `demo/foundry` | working examples and integration tests |

## Quick start

```sh
# Hardhat 3
npm install --save-dev @qorechain/hardhat-plugin hardhat@^3
# Foundry
npm install --save-dev @qorechain/foundry
```

See each package's README for configuration.

## Before the first EVM transaction

An account needs two things on the native lane before QoreChain admits its EVM transactions:
a registered post-quantum (ML-DSA-87) key with proof of possession, and an open EVM
authorisation window. QoreX and `@qorechain/sdk` do both for real accounts. For testnet
development keys, `scripts/qore-account.mjs` does it:

```sh
cd scripts && npm install
node qore-account.mjs new dev          # key saved in ../.keys/dev.json (mode 600, gitignored)
# get testnet QOR for the printed qor1 address from the testnet faucet, then:
node qore-account.mjs register dev
node qore-account.mjs window dev       # 600 blocks, 10 transactions, 0.3 QOR
eval "$(node qore-account.mjs env dev)"  # QORE_PRIVATE_KEY for Hardhat / Foundry
```

The script works on the testnet only.

## Gas cap

Every EVM transaction is limited to 16,777,216 gas. The Hardhat plugin, the Foundry profile and
`qcast` refuse a larger transaction before it is signed.

## Tests

```sh
(cd packages/hardhat-plugin && npm ci && npm test)
(cd demo/hardhat && npm ci && npm test)
(cd demo/foundry && forge test)
```

## License

Apache-2.0, see [LICENSE](LICENSE).
