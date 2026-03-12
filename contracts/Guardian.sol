// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

/// @dev Minimal interface for querying YieldPortVault health
interface IVaultHealth {
    function totalAssets() external view returns (uint256);
    function totalSupply() external view returns (uint256);
    function getVaultCount() external view returns (uint256);
    function getAllocations() external view returns (
        string[] memory chainNames,
        uint256[] memory amounts,
        uint256[] memory apys
    );
    function emergencyWithdrawAll() external;
}

/// @title Guardian - Simplified vault health monitor for YieldPort
/// @notice Monitors vault health, tracks utilization, and can trigger
///         emergency withdrawals on YieldPortVault.
/// @dev Prototype: simplified checks, mock health scoring.
contract Guardian is Ownable {

    // --- Enums ---
    enum RiskLevel { LOW, MEDIUM, HIGH, CRITICAL }

    // --- Structs ---
    struct HealthReport {
        uint256 totalDeposited;
        uint256 totalAllocated;
        uint256 idleFunds;
        uint256 utilizationBps;   // basis points (9000 = 90%)
        RiskLevel risk;
        uint256 timestamp;
    }

    // --- State ---
    address public vault;
    uint256 public utilizationThreshold = 9000; // 90% in bps
    uint256 public lastCheckTime;
    HealthReport public lastReport;

    // --- Events ---
    event HealthChecked(uint256 utilizationBps, RiskLevel risk);
    event EmergencyTriggered(address indexed triggeredBy, string reason);
    event ThresholdUpdated(uint256 newThreshold);

    // --- Errors ---
    error VaultNotSet();
    error InvalidThreshold();

    constructor(address _vault) Ownable(msg.sender) {
        vault = _vault;
    }

    // ============================================================
    //                   HEALTH CHECK
    // ============================================================

    /// @notice Perform a health check on the vault
    /// @return report The health report
    function checkHealth() external returns (HealthReport memory report) {
        if (vault == address(0)) revert VaultNotSet();

        IVaultHealth v = IVaultHealth(vault);

        uint256 totalAssets = v.totalAssets();
        uint256 totalSupply = v.totalSupply();

        // Get allocations
        (, uint256[] memory amounts, ) = v.getAllocations();
        uint256 totalAllocated = 0;
        for (uint256 i = 0; i < amounts.length; i++) {
            totalAllocated += amounts[i];
        }

        uint256 idleFunds = totalAssets > totalAllocated ? totalAssets - totalAllocated : 0;

        // Calculate utilization (how much is deployed vs total)
        uint256 utilizationBps = totalAssets > 0
            ? (totalAllocated * 10000) / totalAssets
            : 0;

        // Determine risk level
        RiskLevel risk;
        if (utilizationBps >= 9500) {
            risk = RiskLevel.CRITICAL;
        } else if (utilizationBps >= utilizationThreshold) {
            risk = RiskLevel.HIGH;
        } else if (utilizationBps >= 7000) {
            risk = RiskLevel.MEDIUM;
        } else {
            risk = RiskLevel.LOW;
        }

        report = HealthReport({
            totalDeposited: totalSupply,
            totalAllocated: totalAllocated,
            idleFunds: idleFunds,
            utilizationBps: utilizationBps,
            risk: risk,
            timestamp: block.timestamp
        });

        lastReport = report;
        lastCheckTime = block.timestamp;

        emit HealthChecked(utilizationBps, risk);
        return report;
    }

    // ============================================================
    //                   EMERGENCY ACTIONS
    // ============================================================

    /// @notice Trigger emergency withdrawal on the vault
    /// @dev Only owner can trigger this. Calls vault's emergencyWithdrawAll().
    function triggerEmergencyWithdraw(string calldata reason) external onlyOwner {
        if (vault == address(0)) revert VaultNotSet();

        IVaultHealth(vault).emergencyWithdrawAll();

        emit EmergencyTriggered(msg.sender, reason);
    }

    // ============================================================
    //                   VIEW FUNCTIONS
    // ============================================================

    /// @notice Get the last health report
    function getLastReport() external view returns (HealthReport memory) {
        return lastReport;
    }

    /// @notice Quick risk check without state update
    function getRiskLevel() external view returns (RiskLevel) {
        if (vault == address(0)) return RiskLevel.LOW;

        IVaultHealth v = IVaultHealth(vault);
        uint256 totalAssets = v.totalAssets();

        (, uint256[] memory amounts, ) = v.getAllocations();
        uint256 totalAllocated = 0;
        for (uint256 i = 0; i < amounts.length; i++) {
            totalAllocated += amounts[i];
        }

        uint256 utilizationBps = totalAssets > 0
            ? (totalAllocated * 10000) / totalAssets
            : 0;

        if (utilizationBps >= 9500) return RiskLevel.CRITICAL;
        if (utilizationBps >= utilizationThreshold) return RiskLevel.HIGH;
        if (utilizationBps >= 7000) return RiskLevel.MEDIUM;
        return RiskLevel.LOW;
    }

    // ============================================================
    //                   ADMIN
    // ============================================================

    /// @notice Update utilization threshold
    function setThreshold(uint256 newThreshold) external onlyOwner {
        if (newThreshold > 10000) revert InvalidThreshold();
        utilizationThreshold = newThreshold;
        emit ThresholdUpdated(newThreshold);
    }

    /// @notice Update vault address
    function setVault(address _vault) external onlyOwner {
        vault = _vault;
    }
}
