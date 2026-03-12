import { ethers } from "hardhat";
import { IERC20, YieldPortVault } from "../typechain-types";

// Replace with the user's private key ONLY if needed, otherwise use signers[0]
// const PRIVATE_KEY = process.env.PRIVATE_KEY; 

const USDC_ADDRESS = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const VAULT_ADDRESS = "0x53ed599FCD9164C54aFb6aA276b7e3d96A3a8694";

async function main() {
    console.log("\n🛡️  Robust Approve & Deposit Script");
    console.log("=".repeat(60));

    // setup signer
    const signers = await ethers.getSigners();
    const user = signers[0];

    console.log(`User: ${user.address}`);

    // Get contracts
    const usdc = await ethers.getContractAt("IERC20", USDC_ADDRESS, user) as IERC20;
    const vault = await ethers.getContractAt("YieldPortVault", VAULT_ADDRESS, user) as YieldPortVault;

    // 1. Get Nonce manually to be sure
    let nonce = await user.getNonce();
    console.log(`Current Nonce (from network): ${nonce}`);

    // 2. Approve
    const amount = ethers.parseUnits("1.0", 6); // 1 USDC

    // Check existing allowance first
    const currentAllowance = await usdc.allowance(user.address, VAULT_ADDRESS);
    console.log(`Current Allowance: ${ethers.formatUnits(currentAllowance, 6)} USDC`);

    if (currentAllowance < amount) {
        // User requested EXACT amount approval
        console.log(`\n🔹 Action: Approving ${ethers.formatUnits(amount, 6)} USDC... (Nonce: ${nonce})`);
        try {
            const txApprove = await usdc.approve(VAULT_ADDRESS, amount, {
                nonce: nonce,
                gasLimit: 100000
            });
            console.log(`   Tx Hash: ${txApprove.hash}`);
            console.log("   Waiting for confirmation...");
            await txApprove.wait(1);
            console.log("   ✅ Approved!");

            // Increment local nonce tracking for next tx
            nonce++;
        } catch (e: any) {
            if (e.message.includes("nonce too low")) {
                console.log("❌ Approve Failed: Nonce too low. A pending tx might be stuck.");
                console.log("   Try increasing nonce manually or checking block explorer.");
            }
            throw e;
        }
    } else {
        console.log("✅ Allowance sufficient, skipping approve.");
        // If we skipped, we check nonce again just in case (though it shouldn't have changed)
        nonce = await user.getNonce();
    }

    // 3. Deposit
    console.log(`\n🔹 Action: Depositing 1.0 USDC... (Nonce: ${nonce})`);
    try {
        // Ensure we force local deposit or verify it works first?
        // Actually, user just wants deposit to work.
        // But remember, if APY favors Remote, funds get stuck in Remote!
        // We warn them.

        const [name, apy, chainId] = await vault.getBestVault();
        if (chainId.toString() !== "1301") { // 1301 is Unichain
            console.log(`⚠️  WARNING: Best Vault is ${name} (Remote). Your funds might get stuck if withdrawal is not supported!`);
            // Proceed anyway as they just want to fix the "nonce/deposit" error for now.
        }

        const txDeposit = await vault.deposit(amount, user.address, {
            nonce: nonce,
            gasLimit: 500000 // Force gas limit to avoid estimation issues
        });
        console.log(`   Tx Hash: ${txDeposit.hash}`);
        console.log("   Waiting for confirmation...");
        const receipt = await txDeposit.wait(1);
        console.log("   ✅ Deposit Successful!");
        console.log(`   Gas Used: ${receipt?.gasUsed}`);
    } catch (e: any) {
        console.error("\n❌ Deposit Failed:");
        console.error(e.message);
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
