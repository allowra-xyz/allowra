// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Read-only helper the index scripts place by eth_call state override (never deployed): code hashes of many
///         addresses in one call.
contract AllowraReadHelper {
    function codeHashes(address[] calldata a) external view returns (bytes32[] memory h) {
        h = new bytes32[](a.length);
        for (uint256 i; i < a.length; i++) h[i] = a[i].codehash;
    }
}
