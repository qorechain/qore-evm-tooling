# @qorechain/hardhat-plugin

QoreChain EVM support for Hardhat 3.

```sh
npm install --save-dev @qorechain/hardhat-plugin hardhat@^3
```

Node.js 22 or later.

```js
// hardhat.config.js
import { defineConfig } from "hardhat/config";
import hardhatEthers from "@nomicfoundation/hardhat-ethers";
import qorechain from "@qorechain/hardhat-plugin";

export default defineConfig({
  plugins: [hardhatEthers, qorechain],
  solidity: "0.8.28",
});
```

## Networks

Added unless you define a network with the same name (`qorechain.presets: false` turns them off):

| Name | Chain id | RPC |
| --- | --- | --- |
| `qoreDiana` | 9800 | https://evm-testnet.qore.host |
| `qoreMainnet` | 9801 | https://evm.qore.host |
| `qoreLocal` | 9800 | http://127.0.0.1:8545 |

Accounts default to the `QORE_PRIVATE_KEY` config variable (`npx hardhat keystore set QORE_PRIVATE_KEY`
or the environment). The account needs a registered PQC key and an open EVM window.

## Gas-cap guard

QoreChain refuses any EVM transaction above 16,777,216 gas. On QoreChain networks the plugin
checks every `eth_sendTransaction`, `eth_signTransaction` and `eth_sendRawTransaction`:

- a gas limit above the cap fails with `QORE_GAS_CAP_EXCEEDED` before anything is signed;
- with no gas limit, the plugin estimates first and applies the same check;
- if the node cannot estimate that high (public endpoints estimate up to 5,000,000 gas on
  testnet), the error is `QORE_ESTIMATE_LIMIT`: set an explicit gas limit or split the work.

`qorechain: { gasCap: false }` turns the guard off; a number replaces the cap.

## Precompiles

```js
const { qore } = await hre.network.getOrCreate("qoreDiana");
await qore.status();                 // cap, active precompiles, bridge callback switch
await qore.pqcKeyStatus(address);    // { registered, algorithmId, pubkey, possessionProven }
await qore.rlConsensusParams();      // { blockTimeMs, baseGasPrice, validatorSetSize, epoch }
qore.crossVmCallData({ targetVM: 1, targetContract: "qor1...", payload: { ping: {} } });
```

An inactive precompile has no code; the readers throw `PrecompileInactiveError` instead of
returning zeros. `npx hardhat qore status --network qoreDiana` prints what is active.

## Verify

The QoreChain explorer answers the Etherscan API:

| Chain | API URL |
| --- | --- |
| 9800 | https://explore.qore.network/api/etherscan/testnet |
| 9801 | https://explore.qore.network/api/etherscan/mainnet |

```bash
npx hardhat qore verify --network qoreDiana --address 0x... --contract Counter --constructor-args '[41]'
npx hardhat qore verify --network qoreDiana --address 0x... --contract Counter --deploy-tx 0x...
```

Verification needs the explorer's verification API to be enabled on that network; until it is,
the explorer answers that verification is not enabled.

`--deploy-tx` reads the constructor arguments from the creation transaction and lets the
explorer check them. The explorer limits submissions per IP (polls are not limited); on a
limit answer the task waits and submits again, up to 3 times. Override the URL with `qorechain.explorer.chains[<id>].apiUrl` or
`QORE_EXPLORER_API_URL`. The official `@nomicfoundation/hardhat-verify` also works: the
plugin registers the explorer for chains 9800 and 9801.

A local mock of the explorer API for tests: `node mock/etherscan-mock.js [port] [--log file]`.

## Other tasks

- `npx hardhat qore window --network qoreDiana [--address 0x...]`: EVM window of an account.
