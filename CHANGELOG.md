# Changelog

All notable changes to this project are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-24

First public release of `@qorechain/hardhat-plugin`, `@qorechain/foundry` and
`@qorechain/evm-contracts`.

### Added

- `@qorechain/hardhat-plugin` for Hardhat 3:
  - network presets `qoreDiana` (9800), `qoreMainnet` (9801) and `qoreLocal`;
  - a gas-cap guard on `eth_sendTransaction`, `eth_signTransaction` and `eth_sendRawTransaction`
    that refuses anything above 16,777,216 gas before it is signed (`QORE_GAS_CAP_EXCEEDED`),
    and explains when the node cannot estimate that high (`QORE_ESTIMATE_LIMIT`);
  - read-only precompile helpers (`pqcKeyStatus`, `rlConsensusParams`, risk-score readers) that
    raise `PrecompileInactiveError` for an inactive precompile, and cross-VM call encoders;
  - tasks `qore status`, `qore window` and `qore verify` (Etherscan-compatible explorer API,
    constructor arguments from the creation transaction with `--deploy-tx`);
  - a local mock of the explorer API for tests (`mock/etherscan-mock.js`);
  - TypeScript typings.
- `@qorechain/foundry`: `foundry.toml` profile with the gas cap as `gas_limit`, RPC endpoints and
  explorer settings; `QoreChain.sol` with `QoreTest` (precompile mocks) and `QoreScript`
  (mainnet needs `QORE_ALLOW_MAINNET=1`); `qcast`, a `cast` wrapper with the gas-cap guard.
- `@qorechain/evm-contracts`: `QorePrecompiles.sol` with interfaces for the cross-VM bridge,
  post-quantum, risk-score and consensus precompiles and a helper library.
- `scripts/qore-account.mjs`: testnet helper to create an account, register its post-quantum key
  and open or close an EVM window.
- Hardhat and Foundry demo projects with integration tests.
- The plugin depends on `@qorechain/evm` `^0.17.1`.

[0.1.0]: https://github.com/qorechain/qore-evm-tooling/releases/tag/v0.1.0
