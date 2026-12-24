// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

import {QoreScript} from "qore-foundry/QoreChain.sol";
import {Counter} from "demo-contracts/Counter.sol";
import {QoreProbe} from "demo-contracts/QoreProbe.sol";

/// forge script script/Deploy.s.sol:Deploy --rpc-url qore_diana --broadcast --gas-estimate-multiplier 120
/// (QORE_PRIVATE_KEY: a key with a registered PQC key and a live EVM window)
///
/// Note: forge runs the script in its own EVM first, and that EVM has no QoreChain precompiles
/// (0x0901, 0x0A01, 0x0A02, 0x0C01). A script call that reaches one fails there with
/// QorePrecompileInactive. Deploy from the script, then call precompile-reading functions with
/// `cast send` (the node runs them), or mock the precompile in the script (QoreTest mocks).
contract Deploy is QoreScript {
    function run() external {
        requireNetworkAllowed();
        requireCapProfile();
        uint256 key = qvm.envUint("QORE_PRIVATE_KEY");
        qvm.startBroadcast(key);
        Counter counter = new Counter(41);
        counter.increment();
        new QoreProbe();
        qvm.stopBroadcast();
        require(counter.number() == 42, "counter");
    }
}

/// Shows the preset's guard on the script side: the simulation runs each call with the
/// network's per-transaction cap, so work that needs more fails before any broadcast.
///   COUNTER=0x... forge script script/Deploy.s.sol:BurnOverCap --rpc-url qore_diana
contract BurnOverCap is QoreScript {
    function run() external {
        requireCapProfile();
        Counter counter = Counter(qvm.envAddress("COUNTER"));
        qvm.startBroadcast(qvm.envUint("QORE_PRIVATE_KEY"));
        counter.burn(800);
        qvm.stopBroadcast();
    }
}
