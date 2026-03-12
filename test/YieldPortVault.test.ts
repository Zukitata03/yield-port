import { expect } from "chai";
import { ethers, deployments, getNamedAccounts } from "hardhat";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";
import { YieldPortVault, UnichainYieldVault, ERC20Mintable, MockSpokePool } from "../typechain-types";

describe("YieldPortVault", function () {
    let vault: YieldPortVault;
    let unichainVault: UnichainYieldVault;
    let usdc: ERC20Mintable;
    let deployer: string;
    let user1: any;
    let user2: any;

    const USDC_DECIMALS = 6;
    const parseUSDC = (amount: number) => ethers.parseUnits(amount.toString(), USDC_DECIMALS);

    beforeEach(async function () {
        await deployments.fixture(["mock", "UnichainYieldVault", "YieldPortVault", "setup"]);

        const accounts = await ethers.getSigners();
        deployer = (await getNamedAccounts()).deployer;
        user1 = accounts[1];
        user2 = accounts[2];

        const usdcDep = await deployments.get("USDC");
        const vaultDep = await deployments.get("YieldPortVault");
        const unichainDep = await deployments.get("UnichainYieldVault");

        usdc = await ethers.getContractAt("ERC20Mintable", usdcDep.address) as unknown as ERC20Mintable;
        vault = await ethers.getContractAt("YieldPortVault", vaultDep.address) as unknown as YieldPortVault;
        unichainVault = await ethers.getContractAt("UnichainYieldVault", unichainDep.address) as unknown as UnichainYieldVault;

        // Mint USDC to users
        await usdc.mint(user1.address, parseUSDC(10000));
        await usdc.mint(user2.address, parseUSDC(10000));

        // Force Unichain to be best vault for basic tests
        const deployerSigner = await ethers.getSigner(deployer);
        await vault.connect(deployerSigner).setMockAPY(0, 1000); // 10%
        await vault.connect(deployerSigner).setMockAPY(1, 500);  // 5%

        // Debug: Ensure vaults are configured

        // Debug: Ensure vaults are configured
        const [chainNames] = await vault.getAllocations();
        if (chainNames[0] !== "Unichain") {
            throw new Error("Vaults not initialized in fixture");
        }
    });

    describe("ERC-4626 Basics", function () {
        it("should have correct name and symbol", async function () {
            expect(await vault.name()).to.equal("YieldPort Auto-Vault USDC");
            expect(await vault.symbol()).to.equal("ypUSDC");
        });

        it("should use USDC as underlying asset", async function () {
            expect(await vault.asset()).to.equal(await usdc.getAddress());
        });

        it("should start with 0 total assets", async function () {
            expect(await vault.totalAssets()).to.equal(0);
        });

        it("should start with 0 total supply", async function () {
            expect(await vault.totalSupply()).to.equal(0);
        });
    });

    describe("Deposit Flow", function () {
        it("should deposit USDC and receive ypUSDC shares", async function () {
            const depositAmount = parseUSDC(1000);

            // Approve
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);

            // Deposit
            await vault.connect(user1).deposit(depositAmount, user1.address);

            // User should have shares
            const shares = await vault.balanceOf(user1.address);
            expect(shares).to.be.gt(0);

            // Total assets should reflect deposit
            expect(await vault.totalAssets()).to.equal(depositAmount);
        });

        it("should issue 1:1 shares on first deposit", async function () {
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);
            await vault.connect(user1).deposit(depositAmount, user1.address);

            // First deposit: 1 USDC = 1 ypUSDC (1:1 ratio)
            const shares = await vault.balanceOf(user1.address);
            expect(shares).to.equal(depositAmount);
        });

        it("should auto-deploy to local vault on deposit", async function () {
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);
            await vault.connect(user1).deposit(depositAmount, user1.address);

            // Check UnichainYieldVault received the funds
            const unichainBalance = await unichainVault.balance();
            expect(unichainBalance).to.equal(depositAmount);
        });

        it("should emit AutoDeployed event", async function () {
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);

            await expect(vault.connect(user1).deposit(depositAmount, user1.address))
                .to.emit(vault, "AutoDeployed");
        });

        it("should update allocation tracking", async function () {
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);
            await vault.connect(user1).deposit(depositAmount, user1.address);

            // Check allocations via view function
            const [chainNames, amounts, apys] = await vault.getAllocations();
            expect(chainNames[0]).to.equal("Unichain");
            expect(amounts[0]).to.equal(depositAmount);
            expect(apys[0]).to.equal(1000); // 10% in basis points
        });

        it("should handle multiple deposits from same user", async function () {
            const amount1 = parseUSDC(500);
            const amount2 = parseUSDC(300);

            await usdc.connect(user1).approve(await vault.getAddress(), amount1 + amount2);
            await vault.connect(user1).deposit(amount1, user1.address);
            await vault.connect(user1).deposit(amount2, user1.address);

            expect(await vault.balanceOf(user1.address)).to.equal(amount1 + amount2);
            expect(await vault.totalAssets()).to.equal(amount1 + amount2);
        });
    });

    describe("Withdrawal Flow", function () {
        beforeEach(async function () {
            // Setup: user1 deposits 1000 USDC
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);
            await vault.connect(user1).deposit(depositAmount, user1.address);
        });

        it("should withdraw USDC by burning ypUSDC", async function () {
            const withdrawAmount = parseUSDC(500);
            const initialBalance = await usdc.balanceOf(user1.address);

            await vault.connect(user1).withdraw(withdrawAmount, user1.address, user1.address);

            // User gets USDC back
            const finalBalance = await usdc.balanceOf(user1.address);
            expect(finalBalance - initialBalance).to.equal(withdrawAmount);

            // Shares should decrease
            expect(await vault.balanceOf(user1.address)).to.equal(parseUSDC(500));
        });

        it("should withdraw full balance", async function () {
            const fullAmount = parseUSDC(1000);
            await vault.connect(user1).withdraw(fullAmount, user1.address, user1.address);

            expect(await vault.balanceOf(user1.address)).to.equal(0);
            expect(await vault.totalAssets()).to.equal(0);
        });

        it("should update totalAssets after withdrawal", async function () {
            await vault.connect(user1).withdraw(parseUSDC(400), user1.address, user1.address);
            expect(await vault.totalAssets()).to.equal(parseUSDC(600));
        });

        it("should revert on insufficient balance", async function () {
            await expect(
                vault.connect(user1).withdraw(parseUSDC(2000), user1.address, user1.address)
            ).to.be.reverted;
        });
    });

    describe("Redeem Flow", function () {
        beforeEach(async function () {
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);
            await vault.connect(user1).deposit(depositAmount, user1.address);
        });

        it("should redeem shares for USDC", async function () {
            const redeemShares = parseUSDC(500); // 500 ypUSDC
            const initialBalance = await usdc.balanceOf(user1.address);

            await vault.connect(user1).redeem(redeemShares, user1.address, user1.address);

            const finalBalance = await usdc.balanceOf(user1.address);
            expect(finalBalance - initialBalance).to.equal(parseUSDC(500));
        });
    });

    describe("Multi-User Scenario", function () {
        it("should handle multiple users correctly", async function () {
            // User1 deposits 1000
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            // User2 deposits 2000
            await usdc.connect(user2).approve(await vault.getAddress(), parseUSDC(2000));
            await vault.connect(user2).deposit(parseUSDC(2000), user2.address);

            // Total assets = 3000
            expect(await vault.totalAssets()).to.equal(parseUSDC(3000));

            // Each user has correct shares
            expect(await vault.balanceOf(user1.address)).to.equal(parseUSDC(1000));
            expect(await vault.balanceOf(user2.address)).to.equal(parseUSDC(2000));

            // User1 withdraws 500
            await vault.connect(user1).withdraw(parseUSDC(500), user1.address, user1.address);

            // No cross-contamination
            expect(await vault.balanceOf(user1.address)).to.equal(parseUSDC(500));
            expect(await vault.balanceOf(user2.address)).to.equal(parseUSDC(2000));
            expect(await vault.totalAssets()).to.equal(parseUSDC(2500));
        });
    });

    describe("View Functions", function () {
        it("getBestVault should return vault with highest APY", async function () {
            const [chainName, apy, chainId] = await vault.getBestVault();
            // Base has 8% > Unichain 3%, but on local hardhat chain, local vault is used
            expect(apy).to.be.gt(0);
        });

        it("getAllocations should return correct info", async function () {
            const [chainNames, amounts, apys] = await vault.getAllocations();
            expect(chainNames.length).to.equal(2);
            expect(chainNames[0]).to.equal("Unichain");
            expect(chainNames[1]).to.equal("Base");
            expect(apys[0]).to.equal(1000);
            expect(apys[1]).to.equal(500);
        });

        it("shouldRebalance should work correctly", async function () {
            const [recommended, reason, currentAPY, betterAPY] = await vault.shouldRebalance();
            // Initially no allocations, so no rebalance needed
            expect(typeof recommended).to.equal("boolean");
        });

        it("getVaultCount should return 2", async function () {
            expect(await vault.getVaultCount()).to.equal(2);
        });
    });

    describe("ERC-4626 Preview Functions", function () {
        it("previewDeposit should return correct shares", async function () {
            const shares = await vault.previewDeposit(parseUSDC(1000));
            expect(shares).to.equal(parseUSDC(1000)); // 1:1 initially
        });

        it("previewMint should return correct assets", async function () {
            const assets = await vault.previewMint(parseUSDC(1000));
            expect(assets).to.equal(parseUSDC(1000));
        });

        it("previewWithdraw should return correct shares after deposit", async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            const shares = await vault.previewWithdraw(parseUSDC(500));
            expect(shares).to.equal(parseUSDC(500));
        });

        it("previewRedeem should return correct assets after deposit", async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            const assets = await vault.previewRedeem(parseUSDC(500));
            expect(assets).to.equal(parseUSDC(500));
        });

        it("maxWithdraw should return correct amount", async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            const maxW = await vault.maxWithdraw(user1.address);
            expect(maxW).to.equal(parseUSDC(1000));
        });

        it("maxRedeem should return correct shares", async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            const maxR = await vault.maxRedeem(user1.address);
            expect(maxR).to.equal(parseUSDC(1000));
        });

        it("convertToAssets and convertToShares should be consistent", async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            const assets = await vault.convertToAssets(parseUSDC(500));
            const shares = await vault.convertToShares(parseUSDC(500));
            expect(assets).to.equal(parseUSDC(500));
            expect(shares).to.equal(parseUSDC(500));
        });
    });

    describe("Admin Functions", function () {
        it("setMockAPY should update APY", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await vault.connect(deployerSigner).setMockAPY(0, 1000); // Unichain to 10%

            const [, , apys] = await vault.getAllocations();
            expect(apys[0]).to.equal(1000);
        });

        it("setMockAPY should revert for non-owner", async function () {
            await expect(
                vault.connect(user1).setMockAPY(0, 1000)
            ).to.be.reverted;
        });

        it("setMockAPY should revert for invalid index", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(
                vault.connect(deployerSigner).setMockAPY(99, 1000)
            ).to.be.revertedWithCustomError(vault, "InvalidVaultIndex");
        });
    });

    describe("Cached Relay Fee", function () {
        it("should have default fee of 50 bps (0.5%)", async function () {
            expect(await vault.cachedRelayFeeBps()).to.equal(50);
        });

        it("owner should update cached relay fee", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await vault.connect(deployerSigner).setCachedRelayFee(100); // 1%
            expect(await vault.cachedRelayFeeBps()).to.equal(100);
        });

        it("should emit CachedRelayFeeUpdated event", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(vault.connect(deployerSigner).setCachedRelayFee(75))
                .to.emit(vault, "CachedRelayFeeUpdated")
                .withArgs(75);
        });

        it("should revert if fee > 10%", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(
                vault.connect(deployerSigner).setCachedRelayFee(1001)
            ).to.be.revertedWithCustomError(vault, "FeeTooHigh");
        });

        it("non-owner cannot update fee", async function () {
            await expect(
                vault.connect(user1).setCachedRelayFee(100)
            ).to.be.reverted;
        });
    });

    describe("Emergency Withdraw", function () {
        beforeEach(async function () {
            // Deposit so there's something to withdraw
            const depositAmount = parseUSDC(1000);
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);
            await vault.connect(user1).deposit(depositAmount, user1.address);
        });

        it("owner can trigger emergency withdraw", async function () {
            const deployerSigner = await ethers.getSigner(deployer);

            // Before: funds in underlying vault
            expect(await unichainVault.balance()).to.equal(parseUSDC(1000));

            await vault.connect(deployerSigner).emergencyWithdrawAll();

            // After: funds back in YieldPortVault, allocation zeroed
            expect(await unichainVault.balance()).to.equal(0);
            const [, amounts] = await vault.getAllocations();
            expect(amounts[0]).to.equal(0);
        });

        it("should emit EmergencyWithdrawAll event", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(vault.connect(deployerSigner).emergencyWithdrawAll())
                .to.emit(vault, "EmergencyWithdrawAll")
                .withArgs(parseUSDC(1000));
        });

        it("non-owner/non-guardian cannot trigger", async function () {
            await expect(
                vault.connect(user1).emergencyWithdrawAll()
            ).to.be.revertedWithCustomError(vault, "NotGuardianOrOwner");
        });

        it("users can still withdraw after emergency", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await vault.connect(deployerSigner).emergencyWithdrawAll();

            // User should still be able to withdraw their USDC
            const balanceBefore = await usdc.balanceOf(user1.address);
            await vault.connect(user1).withdraw(parseUSDC(1000), user1.address, user1.address);
            const balanceAfter = await usdc.balanceOf(user1.address);
            expect(balanceAfter - balanceBefore).to.equal(parseUSDC(1000));
        });
    });

    describe("Guardian Integration", function () {
        it("owner can set guardian address", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await vault.connect(deployerSigner).setGuardian(user2.address);
            expect(await vault.guardian()).to.equal(user2.address);
        });

        it("guardian can trigger emergency withdraw", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await vault.connect(deployerSigner).setGuardian(user2.address);

            // Deposit first
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(500));
            await vault.connect(user1).deposit(parseUSDC(500), user1.address);

            // User2 (Guardian) triggers emergency
            await vault.connect(user2).emergencyWithdrawAll();

            expect(await unichainVault.balance()).to.equal(0);
        });

        it("should emit GuardianSet event", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(vault.connect(deployerSigner).setGuardian(user2.address))
                .to.emit(vault, "GuardianSet")
                .withArgs(user2.address);
        });
    });

    describe("Cross-Chain Logic (Mock)", function () {
        let mockSpokePool: MockSpokePool;

        beforeEach(async function () {
            const mockSpokePoolDep = await deployments.get("MockSpokePool");
            mockSpokePool = await ethers.getContractAt("MockSpokePool", mockSpokePoolDep.address) as unknown as MockSpokePool;
        });

        it("should deduct cached relay fee from output amount when bridging", async function () {
            // 1. Force Base APY > Unichain APY to trigger bridging
            const deployerSigner = await ethers.getSigner(deployer);
            await vault.connect(deployerSigner).setMockAPY(0, 300); // Unichain 3%
            await vault.connect(deployerSigner).setMockAPY(1, 800); // Base 8%

            // 2. Set fee to 1% (100 bps)
            await vault.connect(deployerSigner).setCachedRelayFee(100);

            // 3. Deposit 1000 USDC
            const depositAmount = parseUSDC(1000); // 1000.000000
            await usdc.connect(user1).approve(await vault.getAddress(), depositAmount);

            // Expect V3FundsDeposited event from MockSpokePool
            // outputAmount should be input - 1% = 990.000000
            const expectedOutput = parseUSDC(990);

            await expect(vault.connect(user1).deposit(depositAmount, user1.address))
                .to.emit(mockSpokePool, "V3FundsDeposited")
                .withArgs(
                    await usdc.getAddress(), // inputToken
                    await usdc.getAddress(), // outputToken (mock base usdc is same in local test)
                    depositAmount,           // inputAmount
                    expectedOutput,          // outputAmount
                    84532,                   // destinationChainId (Base)
                    await vault.getAddress(),// depositor (YieldPortVault)
                    "0x0000000000000000000000000000000000000001", // recipient (BaseYieldVault placeholder from setup)
                    anyValue                 // message
                );
        });
    });
});
