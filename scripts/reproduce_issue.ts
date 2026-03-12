import { ethers, getNamedAccounts, deployments } from "hardhat";
import { YieldPortVault, IERC20 } from "../typechain-types";

async function main() {
    console.log("\n🧪 Running Reproduction Script: Non-Deployer Deposit/Withdraw");
    console.log("=".repeat(60));


    const { deployer } = await getNamedAccounts();
    const signers = await ethers.getSigners();
    const user = signers[1]; // Use a different account

    console.log(`Deployer: ${deployer}`);
    console.log(`User:     ${user.address}`);

    // Get deployed contracts
    const yieldPortVaultDep = await deployments.get("YieldPortVault");

    // Connect as User
    const yieldPortVault = await ethers.getContractAt(
        "YieldPortVault",
        yieldPortVaultDep.address,
        user
    ) as YieldPortVault;

    // USDC on Unichain Sepolia
    const USDC_ADDRESS = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
    const usdc = await ethers.getContractAt("IERC20", USDC_ADDRESS, user) as IERC20;

    // 1. Get tokens for user (impersonate a whale or just assume they have test tokens?)
    // Note: On a live fork or testnet, we can't easily mint. 
    // We'll check if user has balance. If not, this script might fail if not on a local fork.
    // Assuming we are running on a fork where we can impersonate or have funds.

    // For specific reproduction, we'll try to use 'deployer' logic WITHOUT the APY boost first, 
    // then 'user' logic.

    // Let's use deployer for the "default flow" check to avoid funding issues (assuming deployer has funds)
    const signer = await ethers.getSigner(deployer);
    const vaultAsDeployer = yieldPortVault.connect(signer);

    console.log("\n--- Checking Default Config (using Deployer wallet) ---");
    const [name, apy, chainId] = await vaultAsDeployer.getBestVault();
    console.log(`Best Vault: ${name} (ChainID: ${chainId}) APY: ${apy}`);
    // Check if it favors 84532 (Base)

    if (chainId.toString() === "84532") {
        console.log("⚠️  Default config favors Remote Vault (Base).");
    } else {
        console.log("ℹ️  Default config favors Local Vault.");
    }

    const amount = ethers.parseUnits("0.1", 6);
    const hasBalance = await usdc.balanceOf(deployer) >= amount;

    if (hasBalance) {
        console.log("Deployer has funds. Attempting deposit...");
        await usdc.connect(signer).approve(yieldPortVaultDep.address, amount);
        await vaultAsDeployer.deposit(amount, deployer);
        console.log("Deposit successful.");

        console.log("Attempting withdraw...");
        try {
            await vaultAsDeployer.withdraw(amount, deployer, deployer);
            console.log("✅ Withdraw successful!");
        } catch (e: any) {
            console.log("❌ Withdraw FAILED (Expected):");
            if (e.message.includes("InsufficientLocalLiquidity")) {
                console.log("   Reason: InsufficientLocalLiquidity (Funds are stuck in remote/bridge)");
            } else {
                console.log(e.message);
            }
        }
    } else {
        console.log("Skipping deposit test (no funds).");
    }

}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
