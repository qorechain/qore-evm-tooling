# @qorechain/foundry

QoreChain for Foundry.

```sh
npm install --save-dev @qorechain/foundry     # also installs @qorechain/evm-contracts
```

Or, without npm: `forge install qorechain/qore-evm-tooling` and point the remappings below at
`lib/qore-evm-tooling/packages/...`.

- `foundry.toml`: profile with `gas_limit = 16777216` (the per-transaction cap), RPC
  endpoints `qore_diana`, `qore_mainnet`, `qore_local` and the explorer under `[etherscan]`.
- `src/QoreChain.sol`: `QoreChain` (chain ids, cap), `QoreTest` (mock the precompiles in
  `forge test`), `QoreScript` (`requireNetworkAllowed()` needs `QORE_ALLOW_MAINNET=1` on
  mainnet, `requireCapProfile()`).
- `@qorechain/evm-contracts`: interfaces and a library for the precompiles
  (`keyStatus`, `verify`, `verifyFor`, `consensusParams`, `callCosmWasm`, `isActive`).
- `bin/qcast` (`npx qcast ...`): `cast` that refuses `send`/`mktx` with `--gas-limit` above the cap.

Remappings (npm install):

```
@qorechain/evm-contracts/=node_modules/@qorechain/evm-contracts/
qore-foundry/=node_modules/@qorechain/foundry/src/
```

Deploy on the testnet (the key needs a registered PQC key and an open EVM window):

```bash
forge script script/Deploy.s.sol:Deploy --rpc-url qore_diana --broadcast --gas-estimate-multiplier 120
```

`forge script` simulates in its own EVM, which has no QoreChain precompiles: deploy from the
script and call precompile-reading functions with `cast send`, or mock them with `QoreTest`.

Verify (once the explorer's verification API is enabled on the network):

```bash
forge verify-contract <address> src/Counter.sol:Counter --verifier custom \
  --verifier-url https://explore.qore.network/api/etherscan/testnet --verifier-api-key any \
  --chain 9800 --constructor-args $(cast abi-encode "constructor(uint256)" 41) --watch
```

More `cast` examples: `demo/foundry/examples/cast.sh` in the repository.

## License

Apache-2.0
