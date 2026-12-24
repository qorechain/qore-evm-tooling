// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

// QoreChain precompile interfaces and a small helper library.
//
// The interfaces are the chain's own (contracts/interfaces/IQore*.sol in qorechain-core).
// A precompile answers only after governance lists its address in the x/vm parameter
// `active_static_precompiles`; a call to an inactive one succeeds with EMPTY return data.
// The helpers below check the return length and revert with QorePrecompileInactive instead
// of decoding nothing. Read which precompiles a network has active with
// `npx hardhat qore status --network <net>` or GET <rest>/cosmos/evm/vm/v1/params.

/// @notice Cross-VM bridge at 0x0901. Plain CALL only, no value, targetVM 1 (CosmWasm) or 2 (SVM),
/// target on the x/crossvm bridge_allowed_targets list. Gas: 50,000 + 4 per input byte + callee.
interface IQoreCrossVM {
    /// @dev selector 0x3c11078c
    function executeCrossVMCall(uint8 targetVM, string calldata targetContract, bytes calldata payload)
        external
        returns (bytes memory result);

    /// @dev selector 0xe152b7a0; answered only from the v3.3.0 `crossvm-evm-callback` switch.
    /// Use only from a contract written to be reentered.
    function executeCrossVMCallWithCallback(uint8 targetVM, string calldata targetContract, bytes calldata payload)
        external
        returns (bytes memory result);
}

/// @notice ML-DSA-87 verification at 0x0A01 and PQC key status at 0x0A02.
interface IQorePQC {
    /// @dev Gas: 25,000 + 8 per input byte. Invalid input returns false, never reverts.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);

    /// @dev Gas: 2,500 flat. possessionProven is appended after the dynamic pubkey (from v3.2.4).
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

/// @notice Risk-scoring precompiles at 0x0B01 / 0x0B02 (deterministic rules, no state). Not active on the public networks today.
interface IQoreRiskScore {
    function aiRiskScore(bytes calldata txData) external view returns (uint256 score, uint8 level);
    function aiAnomalyCheck(address sender, uint256 amount) external view returns (uint256 anomalyScore, bool flagged);
}

/// @notice Consensus parameters at 0x0C01.
interface IQoreConsensus {
    function rlConsensusParams()
        external
        view
        returns (uint256 blockTime, uint256 baseGasPrice, uint256 validatorSetSize, uint256 epoch);
}

library QorePrecompiles {
    address internal constant CROSSVM_BRIDGE = address(0x0901);
    address internal constant PQC_VERIFY = address(0x0A01);
    address internal constant PQC_KEY_STATUS = address(0x0A02);
    address internal constant RISK_SCORE = address(0x0B01);
    address internal constant ANOMALY_CHECK = address(0x0B02);
    address internal constant RL_CONSENSUS_PARAMS = address(0x0C01);

    uint8 internal constant TARGET_VM_COSMWASM = 1;
    uint8 internal constant TARGET_VM_SVM = 2;
    uint8 internal constant ALGORITHM_ML_DSA_87 = 1;

    /// @notice EIP-7825 per-transaction gas cap, the network default from chain v3.3.0.
    uint256 internal constant TX_GAS_CAP = 16_777_216;

    error QorePrecompileInactive(address precompile);
    error QorePrecompileFailed(address precompile, bytes reason);

    function _staticRead(address precompile, bytes memory data) private view returns (bytes memory ret) {
        bool ok;
        (ok, ret) = precompile.staticcall(data);
        if (!ok) revert QorePrecompileFailed(precompile, ret);
        if (ret.length == 0) revert QorePrecompileInactive(precompile);
    }

    /// @notice Whether a read-only precompile answers (non-empty return data) on this network.
    /// The bridge (0x0901) cannot be probed without a real call; use the network's REST params for it.
    function isActive(address precompile) internal view returns (bool) {
        bytes memory probe;
        if (precompile == RL_CONSENSUS_PARAMS) probe = abi.encodeCall(IQoreConsensus.rlConsensusParams, ());
        else if (precompile == PQC_KEY_STATUS) probe = abi.encodeCall(IQorePQC.pqcKeyStatus, (address(0)));
        else if (precompile == PQC_VERIFY) probe = abi.encodeCall(IQorePQC.pqcVerify, ("", "", ""));
        else if (precompile == RISK_SCORE) probe = abi.encodeCall(IQoreRiskScore.aiRiskScore, (""));
        else if (precompile == ANOMALY_CHECK) probe = abi.encodeCall(IQoreRiskScore.aiAnomalyCheck, (address(0), 0));
        else revert("QorePrecompiles: cannot probe this address");
        (bool ok, bytes memory ret) = precompile.staticcall(probe);
        return ok && ret.length > 0;
    }

    function keyStatus(address account)
        internal
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven)
    {
        bytes memory ret = _staticRead(PQC_KEY_STATUS, abi.encodeCall(IQorePQC.pqcKeyStatus, (account)));
        return abi.decode(ret, (bool, uint8, bytes, bool));
    }

    function verify(bytes memory pubkey, bytes memory signature, bytes memory message) internal view returns (bool) {
        bytes memory ret = _staticRead(PQC_VERIFY, abi.encodeCall(IQorePQC.pqcVerify, (pubkey, signature, message)));
        return abi.decode(ret, (bool));
    }

    /// @notice True only for a valid ML-DSA-87 signature by `who`, with the key the chain holds for
    /// `who`, and only if `who` proved possession of that key (a copied key is otherwise accepted).
    /// Bind `message` to its context (chain id, this contract, a nonce) against replay.
    function verifyFor(address who, bytes memory signature, bytes memory message) internal view returns (bool) {
        (bool registered, uint8 algo, bytes memory pub, bool proven) = keyStatus(who);
        if (!registered || algo != ALGORITHM_ML_DSA_87 || !proven) return false;
        return verify(pub, signature, message);
    }

    function consensusParams()
        internal
        view
        returns (uint256 blockTimeMs, uint256 baseGasPrice, uint256 validatorSetSize, uint256 epoch)
    {
        bytes memory ret = _staticRead(RL_CONSENSUS_PARAMS, abi.encodeCall(IQoreConsensus.rlConsensusParams, ()));
        return abi.decode(ret, (uint256, uint256, uint256, uint256));
    }

    /// @notice Call an allowlisted CosmWasm contract through the bridge (plain CALL, no value).
    /// Reverts with the bridge's reason on refusal, or QorePrecompileInactive when the bridge is off.
    function callCosmWasm(string memory contractAddr, bytes memory executeMsgJson) internal returns (bytes memory) {
        (bool ok, bytes memory ret) = CROSSVM_BRIDGE.call(
            abi.encodeCall(IQoreCrossVM.executeCrossVMCall, (TARGET_VM_COSMWASM, contractAddr, executeMsgJson))
        );
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        if (ret.length == 0) revert QorePrecompileInactive(CROSSVM_BRIDGE);
        return abi.decode(ret, (bytes));
    }
}
