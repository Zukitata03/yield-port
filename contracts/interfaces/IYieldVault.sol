// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IYieldVault - Interface for underlying yield vaults
/// @notice Used by YieldPortVault to interact with underlying vaults (Unichain and Base)
interface IYieldVault {
    function deposit(uint256 amount) external;
    function withdraw(uint256 amount) external;
    function getAPY() external view returns (uint256);
    function balance() external view returns (uint256);
}
