import { expect } from "chai";
import { ethers, deployments, getNamedAccounts } from "hardhat";
import { Guardian, YieldPortVault, UnichainYieldVault, ERC20Mintable } from "../typechain-types";

describe("Guardian", function () {
    let guardian: Guardian;
    let vault: YieldPortVault;
    let unichainVault: UnichainYieldVault;
    let usdc: ERC20Mintable;
    let deployer: string;
    let user1: any;
    let user2: any;

    const USDC_DECIMALS = 6;
    const parseUSDC = (amount: number) => ethers.parseUnits(amount.toString(), USDC_DECIMALS);

    beforeEach(async function () {
        await deployments.fixture(["mock", "UnichainYieldVault", "YieldPortVault", "setup", "Guardian", "guardian-setup"]);

        const accounts = await ethers.getSigners();
        deployer = (await getNamedAccounts()).deployer;
        user1 = accounts[1];
        user2 = accounts[2];

        const usdcDep = await deployments.get("USDC");
        const vaultDep = await deployments.get("YieldPortVault");
        const unichainDep = await deployments.get("UnichainYieldVault");
        const guardianDep = await deployments.get("Guardian");

        usdc = await ethers.getContractAt("ERC20Mintable", usdcDep.address) as unknown as ERC20Mintable;
        vault = await ethers.getContractAt("YieldPortVault", vaultDep.address) as unknown as YieldPortVault;
        unichainVault = await ethers.getContractAt("UnichainYieldVault", unichainDep.address) as unknown as UnichainYieldVault;
        guardian = await ethers.getContractAt("Guardian", guardianDep.address) as unknown as Guardian;

        // Mint USDC to users
        await usdc.mint(user1.address, parseUSDC(10000));
        await usdc.mint(user1.address, parseUSDC(10000));

        // Force Unichain to be best vault for basic tests
        const deployerSigner = await ethers.getSigner(deployer);
        await vault.connect(deployerSigner).setMockAPY(0, 1000); // 10%
        await vault.connect(deployerSigner).setMockAPY(1, 500);  // 5%
    });

    describe("Deployment", function () {
        it("should be linked to YieldPortVault", async function () {
            expect(await guardian.vault()).to.equal(await vault.getAddress());
        });

        it("should have default threshold of 90%", async function () {
            expect(await guardian.utilizationThreshold()).to.equal(9000);
        });

        it("should be registered as guardian on vault", async function () {
            expect(await vault.guardian()).to.equal(await guardian.getAddress());
        });
    });

    describe("Health Check", function () {
        it("should report LOW risk when vault is empty", async function () {
            await guardian.checkHealth();
            const report = await guardian.getLastReport();
            expect(report.risk).to.equal(0); // LOW
            expect(report.utilizationBps).to.equal(0);
        });

        it("should report correct utilization after deposit", async function () {
            // Deposit 1000 USDC — all goes to underlying vault
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            await guardian.checkHealth();
            const report = await guardian.getLastReport();

            // All funds deployed = 100% utilization
            expect(report.totalAllocated).to.equal(parseUSDC(1000));
            expect(report.utilizationBps).to.equal(10000); // 100%
            expect(report.risk).to.equal(3); // CRITICAL (>= 95%)
        });

        it("should emit HealthChecked event", async function () {
            await expect(guardian.checkHealth())
                .to.emit(guardian, "HealthChecked");
        });

        it("should update lastCheckTime", async function () {
            await guardian.checkHealth();
            expect(await guardian.lastCheckTime()).to.be.gt(0);
        });
    });

    describe("Risk Level View", function () {
        it("getRiskLevel should return LOW for empty vault", async function () {
            expect(await guardian.getRiskLevel()).to.equal(0); // LOW
        });

        it("getRiskLevel should return CRITICAL for fully deployed vault", async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);

            expect(await guardian.getRiskLevel()).to.equal(3); // CRITICAL
        });
    });

    describe("Emergency Actions", function () {
        beforeEach(async function () {
            await usdc.connect(user1).approve(await vault.getAddress(), parseUSDC(1000));
            await vault.connect(user1).deposit(parseUSDC(1000), user1.address);
        });

        it("owner can trigger emergency withdraw via guardian", async function () {
            const deployerSigner = await ethers.getSigner(deployer);

            expect(await unichainVault.balance()).to.equal(parseUSDC(1000));

            await guardian.connect(deployerSigner).triggerEmergencyWithdraw("High risk detected");

            expect(await unichainVault.balance()).to.equal(0);
        });

        it("should emit EmergencyTriggered event", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(
                guardian.connect(deployerSigner).triggerEmergencyWithdraw("Test emergency")
            ).to.emit(guardian, "EmergencyTriggered");
        });

        it("non-owner cannot trigger emergency", async function () {
            await expect(
                guardian.connect(user1).triggerEmergencyWithdraw("hack attempt")
            ).to.be.reverted;
        });

        it("health should improve after emergency withdraw", async function () {
            const deployerSigner = await ethers.getSigner(deployer);

            // Before: CRITICAL
            expect(await guardian.getRiskLevel()).to.equal(3);

            // Emergency withdraw
            await guardian.connect(deployerSigner).triggerEmergencyWithdraw("High risk");

            // After: LOW (no allocations)
            expect(await guardian.getRiskLevel()).to.equal(0);
        });
    });

    describe("Admin Functions", function () {
        it("should update threshold", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await guardian.connect(deployerSigner).setThreshold(8000); // 80%
            expect(await guardian.utilizationThreshold()).to.equal(8000);
        });

        it("should emit ThresholdUpdated event", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(guardian.connect(deployerSigner).setThreshold(8000))
                .to.emit(guardian, "ThresholdUpdated")
                .withArgs(8000);
        });

        it("should revert for invalid threshold", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await expect(
                guardian.connect(deployerSigner).setThreshold(10001)
            ).to.be.revertedWithCustomError(guardian, "InvalidThreshold");
        });

        it("non-owner cannot update threshold", async function () {
            await expect(
                guardian.connect(user1).setThreshold(8000)
            ).to.be.reverted;
        });

        it("should update vault address", async function () {
            const deployerSigner = await ethers.getSigner(deployer);
            await guardian.connect(deployerSigner).setVault(user1.address);
            expect(await guardian.vault()).to.equal(user1.address);
        });
    });
});
