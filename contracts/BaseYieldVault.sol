// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "./interfaces/IYieldVault.sol";
import "./interfaces/ISpokePool.sol";

/// @title BaseYieldVault - Remote yield vault on Base chain
/// @notice Receives bridged funds from YieldPortVault on Unichain,
///         holds them for yield, and can bridge back on request.
/// @dev Prototype: mock 8% APY, no real yield, simplified bridge-back logic.
contract BaseYieldVault is IYieldVault, Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdc;
    uint256 public totalDeposited;
    uint256 public constant MOCK_APY = 800; // 8% in basis points

    // Across Protocol (Base Sepolia)
    address public spokePool;
    address public usdcUnichain; // USDC on Unichain
    uint256 public hubChainId;   // Unichain chain ID
    address public hubVault;     // YieldPortVault address on Unichain

    // Cached relay fee for bridging back
    uint256 public cachedRelayFeeBps = 50; // 0.5%

    // --- Events ---
    event FundsReceived(address indexed from, uint256 amount);
    event FundsBridgedBack(uint256 amount, uint256 outputAmount);
    event HubVaultSet(address hubVault, uint256 hubChainId);

    // --- Errors ---
    error ZeroAmount();
    error InsufficientBalance();
    error FeeTooHigh();

    constructor(
        address _usdc,
        address _spokePool,
        address _usdcUnichain,
        uint256 _hubChainId,
        address _hubVault
    ) Ownable(msg.sender) {
        usdc = IERC20(_usdc);
        spokePool = _spokePool;
        usdcUnichain = _usdcUnichain;
        hubChainId = _hubChainId;
        hubVault = _hubVault;
    }

    /// @notice Deposit USDC into this vault
    /// @dev Called after bridge relayer delivers funds, or directly for testing
    function deposit(uint256 amount) external override {
        if (amount == 0) revert ZeroAmount();
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        totalDeposited += amount;
        emit FundsReceived(msg.sender, amount);
    }

    /// @notice Withdraw USDC from this vault
    /// @dev Only owner (or keeper) can withdraw for bridging back
    function withdraw(uint256 amount) external override onlyOwner {
        if (amount > totalDeposited) revert InsufficientBalance();
        totalDeposited -= amount;
        usdc.safeTransfer(msg.sender, amount);
    }

    /// @notice Get mock APY
    function getAPY() external pure override returns (uint256) {
        return MOCK_APY;
    }

    /// @notice Get total deposited balance
    function balance() external view override returns (uint256) {
        return totalDeposited;
    }

    /// @notice Bridge funds back to YieldPortVault on Unichain
    /// @param amount Amount of USDC to bridge back
    function bridgeToHub(uint256 amount) external onlyOwner {
        if (amount > totalDeposited) revert InsufficientBalance();

        totalDeposited -= amount;
        usdc.approve(spokePool, amount);

        uint256 outputAmount = amount - (amount * cachedRelayFeeBps) / 10000;
        bytes memory message = abi.encode("BRIDGE_BACK", hubVault);

        ISpokePool(spokePool).depositV3(
            address(this),      // depositor
            hubVault,           // recipient on Unichain
            address(usdc),      // input token
            usdcUnichain,       // output token on Unichain
            amount,
            outputAmount,
            hubChainId,         // destination = Unichain
            address(0),         // exclusive relayer
            uint32(block.timestamp),
            uint32(block.timestamp + 4 hours),
            0,
            message
        );

        emit FundsBridgedBack(amount, outputAmount);
    }

    // --- Admin ---

    /// @notice Update hub vault info
    function setHubVault(address _hubVault, uint256 _hubChainId) external onlyOwner {
        hubVault = _hubVault;
        hubChainId = _hubChainId;
        emit HubVaultSet(_hubVault, _hubChainId);
    }

    /// @notice Update cached relay fee
    function setCachedRelayFee(uint256 feeBps) external onlyOwner {
        if (feeBps > 1000) revert FeeTooHigh();
        cachedRelayFeeBps = feeBps;
    }

    /// @notice Update SpokePool address
    function setSpokePool(address _spokePool) external onlyOwner {
        spokePool = _spokePool;
    }
}
