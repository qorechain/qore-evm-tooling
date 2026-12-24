// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

import {QorePrecompiles} from "@qorechain/evm-contracts/src/QorePrecompiles.sol";

/// Reads QoreChain precompiles from a contract: the PQC key status of an account and the
/// consensus parameters. `probe` records them in a transaction (event + storage).
contract QoreProbe {
    event Probed(address indexed who, bool registered, uint8 algorithmId, uint256 pubkeyLength, bool possessionProven, uint256 blockTimeMs, uint256 epoch);

    bool public lastRegistered;
    bool public lastPossessionProven;
    uint256 public lastBlockTimeMs;

    function keyStatusOf(address who) external view returns (bool registered, uint8 algorithmId, uint256 pubkeyLength, bool possessionProven) {
        bytes memory pub;
        (registered, algorithmId, pub, possessionProven) = QorePrecompiles.keyStatus(who);
        pubkeyLength = pub.length;
    }

    function consensus() external view returns (uint256 blockTimeMs, uint256 baseGasPrice, uint256 validatorSetSize, uint256 epoch) {
        return QorePrecompiles.consensusParams();
    }

    function active(address precompile) external view returns (bool) {
        return QorePrecompiles.isActive(precompile);
    }

    function probe(address who) external {
        (bool registered, uint8 algo, bytes memory pub, bool proven) = QorePrecompiles.keyStatus(who);
        (uint256 blockTimeMs,,, uint256 epoch) = QorePrecompiles.consensusParams();
        lastRegistered = registered;
        lastPossessionProven = proven;
        lastBlockTimeMs = blockTimeMs;
        emit Probed(who, registered, algo, pub.length, proven, blockTimeMs, epoch);
    }
}
