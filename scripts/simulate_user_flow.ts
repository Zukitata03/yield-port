import { ethers, getNamedAccounts, deployments } from "hardhat";
import { YieldPortVault, UnichainYieldVault, IERC20 } from "../typechain-types";

async function main() {
    console.log("\n🧪 Running E2E Test: Deposit & Withdraw Flow");
    console.log("=".repeat(60));

    // 1. Setup & Contracts
    const { deployer } = await getNamedAccounts();
    const signer = await ethers.getSigner(deployer);

    // Get deployed contracts
    const yieldPortVaultDep = await deployments.get("YieldPortVault");
    const unichainVaultDep = await deployments.get("UnichainYieldVault");

    // Connect contracts
    const yieldPortVault = await ethers.getContractAt(
        "YieldPortVault",
        yieldPortVaultDep.address,
        signer
    ) as YieldPortVault;

    const unichainVault = await ethers.getContractAt(
        "UnichainYieldVault",
        unichainVaultDep.address,
        signer
    ) as UnichainYieldVault;

    // USDC on Unichain Sepolia
    const USDC_ADDRESS = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
    const usdc = await ethers.getContractAt("IERC20", USDC_ADDRESS, signer) as IERC20;

    console.log(`📋 User (Deployer): ${deployer}`);
    console.log(`   YieldPortVault: ${yieldPortVaultDep.address}`);
    console.log(`   UnichainVault:  ${unichainVaultDep.address}`);

    // Check USDC Balance
    const balanceBefore = await usdc.balanceOf(deployer);
    console.log(`\n💰 Balance Before: ${ethers.formatUnits(balanceBefore, 6)} USDC`);

    if (balanceBefore === 0n) {
        console.error("❌ You have 0 USDC! Please get testnet tokens first.");
        console.error("   Faucet: https://faucet.circle.com/");
        process.exit(1);
    }

    // 2. Deposit
    const depositAmount = ethers.parseUnits("0.5", 6); // 1 USDC
    console.log(`\n🔹 Action: Depositing 1.0 USDC...`);

    // // FORCE LOCAL VAULT: Set Unichain APY > Base APY
    // // Base is 8% (800), so let's set Unichain to 10% (1000)
    // console.log("   ⚡ Admin: Boosting Unichain APY to 10% to force local deposit...");
    // const txBoost = await yieldPortVault.setMockAPY(0, 1000); // Index 0 = Unichain
    // await txBoost.wait(1);
    // console.log("   ✅ Unichain APY set to 10%");

    // Approve
    const allowance = await usdc.allowance(deployer, yieldPortVaultDep.address);
    if (allowance < depositAmount) {
        process.stdout.write("   Approving USDC... ");
        const txApprove = await usdc.approve(yieldPortVaultDep.address, ethers.MaxUint256);
        await txApprove.wait(1);
        console.log("✅");
    }

    // Deposit
    process.stdout.write("   Depositing... ");
    const txDeposit = await yieldPortVault.deposit(depositAmount, deployer);
    const receiptDeposit = await txDeposit.wait(1);
    console.log("✅ (Tx: " + receiptDeposit?.hash.substring(0, 10) + "...)");

    // Check Shares
    const sharesBalance = await yieldPortVault.balanceOf(deployer);
    console.log(`   Shares Received: ${ethers.formatUnits(sharesBalance, 6)} ypUSDC`);

    // Check Allocations (Where did the money go?)
    const [chains, amounts, apys] = await yieldPortVault.getAllocations();
    console.log("\n📊 Vault Allocations:");
    for (let i = 0; i < chains.length; i++) {
        const allocated = ethers.formatUnits(amounts[i], 6);
        if (amounts[i] > 0n) {
            console.log(`   User funds detected on -> [${chains[i]}] : ${allocated} USDC (@ ${apys[i]}% APY)`);
        }
    }

    // Verify Underlying Vault Balance
    const unichainVaultBalance = await unichainVault.balance();
    console.log(`   UnichainYieldVault actual balance: ${ethers.formatUnits(unichainVaultBalance, 6)} USDC`);


    // 3. Withdraw
    console.log(`\n🔹 Action: Withdrawing 0.5 USDC...`);
    const withdrawAmount = ethers.parseUnits("0.5", 6);

    process.stdout.write("   Withdrawing... ");
    const txWithdraw = await yieldPortVault.withdraw(withdrawAmount, deployer, deployer);
    const receiptWithdraw = await txWithdraw.wait(1);
    console.log("✅ (Tx: " + receiptWithdraw?.hash.substring(0, 10) + "...)");

    // 4. Final Verification
    const balanceAfter = await usdc.balanceOf(deployer);
    const sharesAfter = await yieldPortVault.balanceOf(deployer);
    const finalAllocations = await yieldPortVault.getAllocations();

    console.log("\n🏁 Final State:");
    console.log(`   User USDC Balance: ${ethers.formatUnits(balanceAfter, 6)} USDC`);
    console.log(`   User ypUSDC Shares: ${ethers.formatUnits(sharesAfter, 6)} ypUSDC`);

    const unichainVaultBalanceAfter = await unichainVault.balance();
    console.log(`   UnichainYieldVault Balance: ${ethers.formatUnits(unichainVaultBalanceAfter, 6)} USDC`);

    console.log("=".repeat(60));
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
