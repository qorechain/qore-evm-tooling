# @qorechain/evm-contracts

Solidity interfaces and a helper library for the QoreChain EVM precompiles.

```sh
npm install @qorechain/evm-contracts
```

```solidity
import {QorePrecompiles} from "@qorechain/evm-contracts/src/QorePrecompiles.sol";

(bool registered,,, bool proven) = QorePrecompiles.keyStatus(msg.sender);
```

| Interface | Address | What |
| --- | --- | --- |
| `IQoreCrossVM` | `0x...0901` | cross-VM bridge: `executeCrossVMCall`, `executeCrossVMCallWithCallback` |
| `IQorePQC` | `0x...0A01`, `0x...0A02` | ML-DSA-87 verification and an account's registered post-quantum key |
| `IQoreRiskScore` | `0x...0B01`, `0x...0B02` | rule-based risk scores |
| `IQoreConsensus` | `0x...0C01` | consensus parameters |

`QorePrecompiles` wraps them: `isActive`, `keyStatus`, `verify`, `verifyFor`,
`consensusParams`, `callCosmWasm`.

A precompile answers only after governance lists it in the network's
`active_static_precompiles`; a call to an inactive one succeeds with empty return data. The
library checks the return length and reverts with `QorePrecompileInactive` instead of decoding
nothing. Check which are active with `npx hardhat qore status --network <net>` or
`GET <rest>/cosmos/evm/vm/v1/params`.

## License

Apache-2.0
