// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import "hardhat/console.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "./interfaces/IYieldVault.sol";
import "./interfaces/ISpokePool.sol";

/// @title YieldPortVault - ERC-4626 Auto-Pilot Yield Aggregator
/// @notice Main hub vault. Users deposit the vault asset and receive ypUSDC shares.
///         Auto-deploys funds to highest-yield vault across chains.
/// @dev Prototype: mock APYs, simplified Across integration, no real yield accrual.
contract YieldPortVault is ERC4626, ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    // --- Structs ---
    struct VaultAllocation {
        uint256 chainId;
        address vaultAddress;
        uint256 allocatedAmount;
        uint256 mockAPY; // basis points: 300 = 3%, 800 = 8%
        string chainName;
    }

    // --- State ---
    VaultAllocation[] public vaults;
    mapping(uint256 => uint256) public totalAllocatedPerChain;
    uint256 public immutable localChainId;

    // Across Protocol
    address public spokePool;
    address public usdcBase; // Destination output token for remote bridge (legacy name)
    uint256 public cachedRelayFeeBps = 50; // 0.5% default, updated off-chain

    // Guardian
    address public guardian;

    // Rebalancing config
    uint256 public constant REBALANCE_THRESHOLD = 100; 
    uint256 public lastRebalanceTime;
    uint256 public constant MIN_REBALANCE_INTERVAL = 1 hours;

    // --- Events ---
    event AutoDeployed(uint256 amount, uint256 toChainId);
    event Rebalanced(uint256 indexed fromChainId, uint256 indexed toChainId, uint256 amount);
    event AllocationUpdated(uint256 indexed chainId, uint256 newAmount);
    event VaultAddressSet(uint256 indexed chainId, address vaultAddress, uint256 mockAPY);
    event MockAPYUpdated(uint256 indexed vaultIndex, uint256 newAPY);
    event CachedRelayFeeUpdated(uint256 newFeeBps);
    event GuardianSet(address guardian);
    event EmergencyWithdrawAll(uint256 totalRecovered);
    event RemoteVaultConfigUpdated(uint256 chainId, string chainName, address outputToken);

    // --- Errors ---
    error NoVaultsConfigured();
    error InsufficientLocalLiquidity();
    error CannotWithdrawFromRemoteVault();
    error TooSoonToRebalance();
    error NoSignificantYieldImprovement();
    error InvalidVaultIndex();
    error VaultAlreadySet();
    error NotGuardianOrOwner();
    error FeeTooHigh();
    error InvalidRemoteChain();
    error InvalidRemoteToken();
    error EmptyChainName();
    error RemoteVaultHasAllocation();

    constructor(
        IERC20 _usdc,
        address _spokePool,
        address _usdcBase
    )
        ERC4626(_usdc)
        ERC20("YieldPort Auto-Vault USDC", "ypUSDC")
        Ownable(msg.sender)
    {
        spokePool = _spokePool;
        usdcBase = _usdcBase;
        localChainId = block.chainid;
        _initializeVaults();
    }

    // ============================================================
    //                    INITIALIZATION
    // ============================================================

    function _initializeVaults() internal {
        // Local vault (index 0) — uses deploy-time chainId
        vaults.push(VaultAllocation({
            chainId: block.chainid,
            vaultAddress: address(0), // Set after deployment
            allocatedAmount: 0,
            mockAPY: 300, // 3%
            chainName: "Unichain"
        }));

        // Remote vault (index 1) - defaults can be overridden via setRemoteVaultConfig
        vaults.push(VaultAllocation({
            chainId: 84532,
            vaultAddress: address(0), // Set after deployment
            allocatedAmount: 0,
            mockAPY: 800, // 8%
            chainName: "Base"
        }));
    }

    /// @notice Set vault addresses after deployment
    /// @param localVault Address of local yield vault
    /// @param remoteVault Address of remote yield vault
    function setVaultAddresses(address localVault, address remoteVault) external onlyOwner {
        if (vaults[0].vaultAddress != address(0)) revert VaultAlreadySet();
        vaults[0].vaultAddress = localVault;
        vaults[1].vaultAddress = remoteVault;
        emit VaultAddressSet(vaults[0].chainId, localVault, vaults[0].mockAPY);
        emit VaultAddressSet(vaults[1].chainId, remoteVault, vaults[1].mockAPY);
    }

    // ============================================================
    //               ERC-4626
    // ============================================================

    /// @notice Deposit USDC and receive ypUSDC shares. Auto-deploys to best vault.
    function deposit(uint256 assets, address receiver)
        public
        override
        nonReentrant
        returns (uint256 shares)
    {
        shares = super.deposit(assets, receiver);

        // AUTO-PILOT: Deploy to best vault
        _autoDeployToHighestYield(assets);

        return shares;
    }

    /// @notice Mint exact shares by depositing USDC. Auto-deploys to best vault.
    function mint(uint256 shares, address receiver)
        public
        override
        nonReentrant
        returns (uint256 assets)
    {
        assets = super.mint(shares, receiver);

        // AUTO-PILOT: Deploy to best vault
        _autoDeployToHighestYield(assets);

        return assets;
    }

    /// @notice Withdraw USDC by burning ypUSDC shares
    function withdraw(uint256 assets, address receiver, address owner)
        public
        override
        nonReentrant
        returns (uint256 shares)
    {
        // Ensure we have enough local liquidity
        uint256 localBalance = IERC20(asset()).balanceOf(address(this));
        if (localBalance < assets) {
            _ensureLiquidity(assets - localBalance);
        }

        shares = super.withdraw(assets, receiver, owner);
        return shares;
    }

    /// @notice Redeem ypUSDC shares for USDC
    function redeem(uint256 shares, address receiver, address owner)
        public
        override
        nonReentrant
        returns (uint256 assets)
    {
        assets = previewRedeem(shares);

        // Ensure we have enough local liquidity
        uint256 localBalance = IERC20(asset()).balanceOf(address(this));
        if (localBalance < assets) {
            _ensureLiquidity(assets - localBalance);
        }

        assets = super.redeem(shares, receiver, owner);
        return assets;
    }

    /// @notice Total USDC managed across all chains + idle in contract
    function totalAssets() public view override returns (uint256) {
        uint256 total = 0;

        for (uint256 i = 0; i < vaults.length; i++) {
            total += vaults[i].allocatedAmount;
        }

        // Add idle USDC sitting in this contract
        total += IERC20(asset()).balanceOf(address(this));

        return total;
    }

    // ============================================================
    //                   AUTO-PILOT LOGIC
    // ============================================================

    /// @notice Deploy funds to the highest-yield vault
    function _autoDeployToHighestYield(uint256 amount) internal {
        console.log("Auto-deploy amount:", amount);
        if (vaults.length == 0) revert NoVaultsConfigured();

        uint256 bestIndex = _findBestVaultIndex();
        VaultAllocation storage best = vaults[bestIndex];
        console.log("Best vault index:", bestIndex);
        console.log("Best vault address:", best.vaultAddress);
        console.log("Best vault chainId:", best.chainId);

        if (best.vaultAddress == address(0)) {
            // Vaults not configured yet — keep funds idle
            console.log("Vault not configured, keeping funds idle");
            return;
        }

        // If bridge not available, only deploy to local vault
        if (best.chainId != localChainId && spokePool == address(0)) {
            best = vaults[0]; // Fallback to local vault
            if (best.vaultAddress == address(0)) return;
        }

        if (best.chainId == localChainId) {
            // Deploy to local vault
            _depositToLocalVault(best, amount);
        } else {
            // Bridge to remote vault
            _bridgeToVault(amount, best);
        }

        emit AutoDeployed(amount, best.chainId);
        emit AllocationUpdated(best.chainId, best.allocatedAmount);
    }

    /// @notice Permissionless rebalance — move funds to highest-yield vault
    function rebalance() external nonReentrant {
        if (block.timestamp < lastRebalanceTime + MIN_REBALANCE_INTERVAL) {
            revert TooSoonToRebalance();
        }

        uint256 currentIndex = _getCurrentPrimaryIndex();
        uint256 bestIndex = _findBestVaultIndex();

        VaultAllocation storage current = vaults[currentIndex];
        VaultAllocation storage best = vaults[bestIndex];

        if (best.mockAPY <= current.mockAPY + REBALANCE_THRESHOLD) {
            revert NoSignificantYieldImprovement();
        }

        uint256 amountToMove = current.allocatedAmount;
        if (amountToMove == 0) return;

        // Withdraw from current
        _withdrawFromVault(current, amountToMove);

        // Deploy to best
        if (best.chainId == localChainId) {
            _depositToLocalVault(best, amountToMove);
        } else {
            _bridgeToVault(amountToMove, best);
        }

        lastRebalanceTime = block.timestamp;

        emit Rebalanced(current.chainId, best.chainId, amountToMove);
        emit AllocationUpdated(current.chainId, current.allocatedAmount);
        emit AllocationUpdated(best.chainId, best.allocatedAmount);
    }

    // ============================================================
    //                   INTERNAL HELPERS
    // ============================================================

    function _findBestVaultIndex() internal view returns (uint256 bestIndex) {
        uint256 bestAPY = 0;
        for (uint256 i = 0; i < vaults.length; i++) {
            if (vaults[i].mockAPY > bestAPY) {
                bestAPY = vaults[i].mockAPY;
                bestIndex = i;
            }
        }
    }

    function _getCurrentPrimaryIndex() internal view returns (uint256 primaryIndex) {
        uint256 maxAllocation = 0;
        for (uint256 i = 0; i < vaults.length; i++) {
            if (vaults[i].allocatedAmount > maxAllocation) {
                maxAllocation = vaults[i].allocatedAmount;
                primaryIndex = i;
            }
        }
    }

    function _depositToLocalVault(VaultAllocation storage vault_, uint256 amount) internal {
        console.log("Depositing to local vault:", vault_.vaultAddress, amount);
        IERC20(asset()).approve(vault_.vaultAddress, amount);
        IYieldVault(vault_.vaultAddress).deposit(amount);
        vault_.allocatedAmount += amount;
        totalAllocatedPerChain[vault_.chainId] += amount;
    }

    function _withdrawFromVault(VaultAllocation storage vault_, uint256 amount) internal {
        if (vault_.chainId == localChainId) {
            IYieldVault(vault_.vaultAddress).withdraw(amount);
            vault_.allocatedAmount -= amount;
            totalAllocatedPerChain[vault_.chainId] -= amount;
        } else {
            // Prototype limitation: can't withdraw from remote vault
            revert CannotWithdrawFromRemoteVault();
        }
    }

    function _ensureLiquidity(uint256 needed) internal {
        // Try withdrawing from local vault first (index 0)
        VaultAllocation storage localVault = vaults[0];
        if (localVault.allocatedAmount >= needed) {
            _withdrawFromVault(localVault, needed);
        } else {
            // Prototype: cannot instantly withdraw from remote chain
            revert InsufficientLocalLiquidity();
        }
    }

    function _bridgeToVault(uint256 amount, VaultAllocation storage targetVault) internal {
        IERC20(asset()).approve(spokePool, amount);

        bytes memory message = abi.encode("AUTO_DEPOSIT", address(this));
        uint256 outputAmount = amount - (amount * cachedRelayFeeBps) / 10000;

        ISpokePool(spokePool).depositV3(
            address(this),
            targetVault.vaultAddress,
            asset(),
            usdcBase,
            amount,
            outputAmount,
            targetVault.chainId,
            address(0),
            uint32(block.timestamp),
            uint32(block.timestamp + 4 hours),
            0,
            message
        );

        targetVault.allocatedAmount += amount;
        totalAllocatedPerChain[targetVault.chainId] += amount;
    }

    // ============================================================
    //                   VIEW FUNCTIONS (FE Integration)
    // ============================================================

    /// @notice Get the current best vault info
    function getBestVault() external view returns (
        string memory chainName,
        uint256 apy,
        uint256 chainId
    ) {
        uint256 bestIndex = _findBestVaultIndex();
        VaultAllocation storage best = vaults[bestIndex];
        return (best.chainName, best.mockAPY, best.chainId);
    }

    /// @notice Get all vault allocations
    function getAllocations() external view returns (
        string[] memory chainNames,
        uint256[] memory amounts,
        uint256[] memory apys
    ) {
        chainNames = new string[](vaults.length);
        amounts = new uint256[](vaults.length);
        apys = new uint256[](vaults.length);

        for (uint256 i = 0; i < vaults.length; i++) {
            chainNames[i] = vaults[i].chainName;
            amounts[i] = vaults[i].allocatedAmount;
            apys[i] = vaults[i].mockAPY;
        }
    }

    /// @notice Check if rebalance is recommended
    function shouldRebalance() external view returns (
        bool recommended,
        string memory reason,
        uint256 currentAPY,
        uint256 betterAPY
    ) {
        uint256 currentIndex = _getCurrentPrimaryIndex();
        uint256 bestIndex = _findBestVaultIndex();

        VaultAllocation storage current = vaults[currentIndex];
        VaultAllocation storage best = vaults[bestIndex];

        if (best.mockAPY > current.mockAPY + REBALANCE_THRESHOLD) {
            return (
                true,
                string(abi.encodePacked("Move to ", best.chainName, " for higher yield")),
                current.mockAPY,
                best.mockAPY
            );
        }

        return (false, "Current allocation is optimal", current.mockAPY, current.mockAPY);
    }

    /// @notice Get number of configured vaults
    function getVaultCount() external view returns (uint256) {
        return vaults.length;
    }

    // ============================================================
    //                   ADMIN / DEMO FUNCTIONS
    // ============================================================

    /// @notice Update mock APY for a vault 
    /// @param vaultIndex Index in vaults array
    /// @param newAPY New APY in basis points
    function setMockAPY(uint256 vaultIndex, uint256 newAPY) external onlyOwner {
        if (vaultIndex >= vaults.length) revert InvalidVaultIndex();
        vaults[vaultIndex].mockAPY = newAPY;
        emit MockAPYUpdated(vaultIndex, newAPY);
    }

    /// @notice Update SpokePool address
    function setSpokePool(address _spokePool) external onlyOwner {
        spokePool = _spokePool;
    }

    /// @notice Update Base USDC address
    function setUsdcBase(address _usdcBase) external onlyOwner {
        usdcBase = _usdcBase;
    }

    /// @notice Update remote chain metadata used by the default remote vault slot (index 1)
    /// @dev Call this before allocating funds remotely.
    function setRemoteVaultConfig(
        uint256 chainId,
        string calldata chainName,
        address outputToken
    ) external onlyOwner {
        if (chainId == 0 || chainId == localChainId) revert InvalidRemoteChain();
        if (outputToken == address(0)) revert InvalidRemoteToken();
        if (bytes(chainName).length == 0) revert EmptyChainName();
        if (vaults[1].allocatedAmount != 0) revert RemoteVaultHasAllocation();

        vaults[1].chainId = chainId;
        vaults[1].chainName = chainName;
        usdcBase = outputToken;

        emit RemoteVaultConfigUpdated(chainId, chainName, outputToken);
    }

    /// @notice Update cached relay fee (from off-chain Across API)
    /// @param feeBps Fee in basis points (e.g. 50 = 0.5%)
    function setCachedRelayFee(uint256 feeBps) external onlyOwner {
        if (feeBps > 1000) revert FeeTooHigh(); // Max 10%
        cachedRelayFeeBps = feeBps;
        emit CachedRelayFeeUpdated(feeBps);
    }

    /// @notice Set guardian address
    function setGuardian(address _guardian) external onlyOwner {
        guardian = _guardian;
        emit GuardianSet(_guardian);
    }

    /// @notice Emergency: withdraw all from local vault
    /// @dev Can be called by guardian or owner
    function emergencyWithdrawAll() external {
        if (msg.sender != guardian && msg.sender != owner()) revert NotGuardianOrOwner();

        VaultAllocation storage localVault = vaults[0];
        uint256 amount = localVault.allocatedAmount;
        if (amount > 0) {
            IYieldVault(localVault.vaultAddress).withdraw(amount);
            localVault.allocatedAmount = 0;
            totalAllocatedPerChain[localVault.chainId] = 0;
        }

        emit EmergencyWithdrawAll(amount);
    }
}
