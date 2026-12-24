// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.20;

contract Counter {
    uint256 public number;
    address public immutable deployer;

    event Incremented(address indexed by, uint256 number);

    constructor(uint256 start) {
        number = start;
        deployer = msg.sender;
    }

    function increment() external {
        number += 1;
        emit Incremented(msg.sender, number);
    }

    /// Burns about `rounds` * 22k gas; used to show the gas-cap guard on a call that needs more than the cap.
    function burn(uint256 rounds) external {
        for (uint256 i = 0; i < rounds; i++) {
            assembly {
                sstore(add(0x1000, i), add(i, 1))
            }
        }
    }
}
