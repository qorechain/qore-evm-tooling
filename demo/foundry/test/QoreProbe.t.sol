// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

import {QoreTest, QoreChain} from "qore-foundry/QoreChain.sol";
import {QorePrecompiles} from "@qorechain/evm-contracts/src/QorePrecompiles.sol";
import {QoreProbe} from "demo-contracts/QoreProbe.sol";
import {Counter} from "demo-contracts/Counter.sol";

contract CosmWasmCaller {
    function ping(string calldata target) external returns (bytes memory) {
        return QorePrecompiles.callCosmWasm(target, bytes('{"ping":{}}'));
    }
}

contract QoreProbeTest is QoreTest {
    QoreProbe probe;
    Counter counter;
    address constant ALICE = address(0xA11CE);

    function setUp() public {
        probe = new QoreProbe();
        counter = new Counter(41);
    }

    function test_KeyStatusThroughMock() public {
        mockPqcKeyStatus(ALICE, true, new bytes(2592), true);
        (bool registered, uint8 algo, uint256 len, bool proven) = probe.keyStatusOf(ALICE);
        require(registered && algo == 1 && len == 2592 && proven, "key status");
    }

    function test_ConsensusThroughMock() public {
        mockConsensusParams(5000, 100, 4, 1);
        (uint256 bt,, uint256 vs, uint256 ep) = probe.consensus();
        require(bt == 5000 && vs == 4 && ep == 1, "consensus");
    }

    function test_InactivePrecompileRevertsClearly() public {
        // No mock: like a network where governance has not activated 0x0A02.
        qvm.expectRevert(abi.encodeWithSelector(QorePrecompiles.QorePrecompileInactive.selector, QorePrecompiles.PQC_KEY_STATUS));
        probe.keyStatusOf(ALICE);
    }

    function test_ProbeRecords() public {
        mockPqcKeyStatus(address(this), true, new bytes(2592), true);
        mockConsensusParams(5000, 100, 4, 1);
        probe.probe(address(this));
        require(probe.lastRegistered() && probe.lastPossessionProven() && probe.lastBlockTimeMs() == 5000, "probe");
    }

    function test_BridgeCallThroughMock() public {
        mockCrossVmCall(bytes("pong"));
        CosmWasmCaller c = new CosmWasmCaller();
        require(keccak256(c.ping("qor1target")) == keccak256("pong"), "bridge");
    }

    function test_VerifyForRequiresPossession() public {
        mockPqcVerify(true);
        mockPqcKeyStatus(ALICE, true, new bytes(2592), false); // copied key: possession not proven
        require(!this.verifyForExternal(ALICE), "must refuse an unproven key");
        mockPqcKeyStatus(ALICE, true, new bytes(2592), true);
        require(this.verifyForExternal(ALICE), "proven key verifies");
    }

    function verifyForExternal(address who) external view returns (bool) {
        return QorePrecompiles.verifyFor(who, hex"01", hex"02");
    }

    function test_IncrementFitsTheCap() public {
        uint256 g = gasleft();
        counter.increment();
        assertWithinQoreGasCap(g - gasleft(), 0);
    }

    /// With the preset's gas_limit = 16,777,216 the test transaction itself has the network's
    /// cap, so work that needs more than one QoreChain transaction allows fails here too.
    function test_BurnOverTheCapFailsUnderThePreset() public {
        require(gasleft() <= QoreChain.TX_GAS_CAP, "run with the preset gas_limit");
        (bool ok,) = address(counter).call(abi.encodeCall(Counter.burn, (800)));
        require(!ok, "800 fresh slots should not fit in one transaction");
    }

    function test_CapAssertion() public {
        this.capCheck(16_000_000); // fits
        try this.capCheck(16_757_000) {
            revert("expected QoreGasCapExceeded");
        } catch (bytes memory err) {
            require(bytes4(err) == QoreGasCapExceeded.selector, "wrong error");
        }
    }

    function capCheck(uint256 used) external pure {
        assertWithinQoreGasCap(used, 0);
    }

    function test_ChainFacts() public pure {
        require(QoreChain.isQoreChain(9800) && QoreChain.isQoreChain(9801) && !QoreChain.isQoreChain(1), "ids");
        require(QoreChain.weiToUqorCeil(1) == 1 && QoreChain.weiToUqorCeil(1e12) == 1 && QoreChain.weiToUqorCeil(1e12 + 1) == 2, "uqor");
    }
}
