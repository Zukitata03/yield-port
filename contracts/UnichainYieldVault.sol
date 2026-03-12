// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title UnichainYieldVault - Local underlying vault on Unichain
/// @notice Receives fund allocations from YieldPortVault. Mock 3% APY.
/// @dev Only the main YieldPortVault can deposit/withdraw.
contract UnichainYieldVault {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdc;
    address public mainVault;

    uint256 public totalDeposited;
    uint256 public constant MOCK_APY = 300; // 3% in basis points

    // --- Events ---
    event Deposited(uint256 amount);
    event Withdrawn(uint256 amount);
    event MainVaultUpdated(address indexed newMainVault);

    // --- Errors ---
    error OnlyMainVault();
    error InsufficientBalance();
    error ZeroAddress();

    modifier onlyMainVault() {
        if (msg.sender != mainVault) revert OnlyMainVault();
        _;
    }

    constructor(address _usdc, address _mainVault) {
        if (_usdc == address(0)) revert ZeroAddress();
        usdc = IERC20(_usdc);
        mainVault = _mainVault;
    }

    /// @notice Update the main vault address (used during deployment setup)
    /// @dev Only callable once when mainVault is deployer or zero
    function setMainVault(address _mainVault) external {
        if (_mainVault == address(0)) revert ZeroAddress();
        // Allow update only if called by current mainVault (deployer initially)
        if (msg.sender != mainVault) revert OnlyMainVault();
        mainVault = _mainVault;
        emit MainVaultUpdated(_mainVault);
    }

    /// @notice Deposit USDC from the main vault
    /// @param amount Amount of USDC to deposit
    function deposit(uint256 amount) external onlyMainVault {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        totalDeposited += amount;
        emit Deposited(amount);
    }

    /// @notice Withdraw USDC back to the main vault
    /// @param amount Amount of USDC to withdraw
    function withdraw(uint256 amount) external onlyMainVault {
        if (totalDeposited < amount) revert InsufficientBalance();
        totalDeposited -= amount;
        usdc.safeTransfer(msg.sender, amount);
        emit Withdrawn(amount);
    }

    /// @notice Get the mock APY in basis points
    function getAPY() external pure returns (uint256) {
        return MOCK_APY;
    }

    /// @notice Get total deposited balance
    function balance() external view returns (uint256) {
        return totalDeposited;
    }
}
