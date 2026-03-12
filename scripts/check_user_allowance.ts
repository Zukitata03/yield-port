import { ethers } from "hardhat";
import { IERC20 } from "../typechain-types";

// Replace with the user address that is failing
const USER_ADDRESS = ""; // <-- SET THIS MANUALY IF DIFFERENT THAN DEPLOYER! 

// If blank, defaults to first signer
const USDC_ADDRESS = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
const VAULT_ADDRESS = "0x53ed599FCD9164C54aFb6aA276b7e3d96A3a8694"; // YieldPortVault (ypUSDC)

async function main() {
    console.log("\n🔍 Checking USDC Allowance...");
    console.log("=".repeat(60));

    const signers = await ethers.getSigners();
    // Default to the first account if USER_ADDRESS is empty
    const user = USER_ADDRESS ? { address: USER_ADDRESS } : signers[0];

    console.log(`User:  ${user.address}`);
    console.log(`Vault: ${VAULT_ADDRESS}`);
    console.log(`USDC:  ${USDC_ADDRESS}`);

    const usdc = await ethers.getContractAt("IERC20", USDC_ADDRESS) as IERC20;

    // Check Balance
    const balance = await usdc.balanceOf(user.address);
    console.log(`\n💰 USDC Balance:   ${ethers.formatUnits(balance, 6)} USDC`);

    // Check Allowance
    const allowance = await usdc.allowance(user.address, VAULT_ADDRESS);
    console.log(`🔓 Allowance:      ${ethers.formatUnits(allowance, 6)} USDC`);

    if (allowance === 0n) {
        console.log("❌ Allowance is ZERO. You must approve significantly more.");
    } else if (allowance < ethers.parseUnits("1", 6)) {
        console.log("⚠️  Allowance is very low. Might be insufficient for your deposit.");
    } else {
        console.log("✅ Allowance looks sufficient for > 1 USDC.");
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
