// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

import {QorePrecompiles, IQorePQC, IQoreConsensus, IQoreCrossVM} from "@qorechain/evm-contracts/src/QorePrecompiles.sol";

/// @notice QoreChain network facts for scripts and tests.
library QoreChain {
    uint256 internal constant TESTNET_CHAIN_ID = 9800; // qorechain-diana
    uint256 internal constant MAINNET_CHAIN_ID = 9801; // qorechain-vladi
    uint256 internal constant TX_GAS_CAP = 16_777_216; // EIP-7825, from chain v3.3.0
    uint256 internal constant UQOR_PER_QOR = 1e6; // native lane: 6 decimals; EVM: 18

    function isQoreChain(uint256 chainId) internal pure returns (bool) {
        return chainId == TESTNET_CHAIN_ID || chainId == MAINNET_CHAIN_ID;
    }

    /// @notice 18-decimal EVM wei to whole uqor, rounding up (as the EVM window counts value).
    function weiToUqorCeil(uint256 weiAmount) internal pure returns (uint256) {
        return (weiAmount + 1e12 - 1) / 1e12;
    }
}

/// @dev The subset of Foundry cheatcodes the helpers use (no forge-std needed).
interface IQoreVm {
    function mockCall(address callee, bytes calldata data, bytes calldata returnData) external;
    function mockCallRevert(address callee, bytes calldata data, bytes calldata revertData) external;
    function clearMockedCalls() external;
    function expectRevert(bytes calldata revertData) external;
    function expectRevert(bytes4 revertData) external;
    function envOr(string calldata name, uint256 defaultValue) external view returns (uint256);
    function envUint(string calldata name) external view returns (uint256);
    function envAddress(string calldata name) external view returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

/// @notice Base for QoreChain tests: precompile mocks (local chains have no QoreChain precompiles)
/// and a gas-cap assertion.
abstract contract QoreTest {
    IQoreVm internal constant qvm = IQoreVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    error QoreGasCapExceeded(uint256 gasUsed, uint256 cap);

    /// @notice Make pqcKeyStatus(account) answer as the chain would.
    function mockPqcKeyStatus(address account, bool registered, bytes memory pubkey, bool possessionProven) internal {
        qvm.mockCall(
            QorePrecompiles.PQC_KEY_STATUS,
            abi.encodeCall(IQorePQC.pqcKeyStatus, (account)),
            abi.encode(registered, registered ? uint8(1) : uint8(0), pubkey, possessionProven)
        );
    }

    /// @notice Make every pqcVerify call answer `valid`.
    function mockPqcVerify(bool valid) internal {
        qvm.mockCall(QorePrecompiles.PQC_VERIFY, abi.encodeWithSelector(IQorePQC.pqcVerify.selector), abi.encode(valid));
    }

    function mockConsensusParams(uint256 blockTimeMs, uint256 baseGasPrice, uint256 validatorSetSize, uint256 epoch) internal {
        qvm.mockCall(
            QorePrecompiles.RL_CONSENSUS_PARAMS,
            abi.encodeCall(IQoreConsensus.rlConsensusParams, ()),
            abi.encode(blockTimeMs, baseGasPrice, validatorSetSize, epoch)
        );
    }

    /// @notice Make the bridge answer `result` for any executeCrossVMCall.
    function mockCrossVmCall(bytes memory result) internal {
        qvm.mockCall(QorePrecompiles.CROSSVM_BRIDGE, abi.encodeWithSelector(IQoreCrossVM.executeCrossVMCall.selector), abi.encode(result));
    }

    /// @notice Revert unless `gasUsed` (plus the 21,000 intrinsic and `calldataGas`) fits in one transaction.
    function assertWithinQoreGasCap(uint256 gasUsed, uint256 calldataGas) internal pure {
        uint256 total = gasUsed + 21_000 + calldataGas;
        if (total > QoreChain.TX_GAS_CAP) revert QoreGasCapExceeded(total, QoreChain.TX_GAS_CAP);
    }
}

/// @notice Base for QoreChain scripts: refuses to run against mainnet unless asked, and checks the cap.
abstract contract QoreScript {
    IQoreVm internal constant qvm = IQoreVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    /// @notice Reverts on chain 9801 unless QORE_ALLOW_MAINNET=1.
    function requireNetworkAllowed() internal view {
        if (block.chainid == QoreChain.MAINNET_CHAIN_ID) {
            require(qvm.envOr("QORE_ALLOW_MAINNET", uint256(0)) == 1, "QoreScript: mainnet needs QORE_ALLOW_MAINNET=1");
        }
    }

    /// @notice Reverts unless the script runs with the network's per-transaction gas cap as its
    /// gas limit (the preset's gas_limit = 16777216), so the simulation step refuses calls that
    /// need more gas than one QoreChain transaction allows. Call it first in run().
    function requireCapProfile() internal view {
        require(gasleft() <= QoreChain.TX_GAS_CAP, "QoreScript: set gas_limit = 16777216 (the QoreChain foundry preset)");
    }
}
