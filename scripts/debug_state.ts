import { ethers, getNamedAccounts, deployments } from "hardhat";
import { YieldPortVault, UnichainYieldVault, IERC20 } from "../typechain-types";

async function main() {
    console.log("\n🔍 Debugging Contract State");
    console.log("=".repeat(60));

    const { deployer } = await getNamedAccounts();
    const signer = await ethers.getSigner(deployer);

    // Get deployed contracts
    const yieldPortVaultDep = await deployments.get("YieldPortVault");
    const unichainVaultDep = await deployments.get("UnichainYieldVault");

    const yieldPortVault = await ethers.getContractAt("YieldPortVault", yieldPortVaultDep.address, signer) as YieldPortVault;
    const unichainVault = await ethers.getContractAt("UnichainYieldVault", unichainVaultDep.address, signer) as UnichainYieldVault;

    // USDC
    const USDC_ADDRESS = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
    const usdc = await ethers.getContractAt("IERC20", USDC_ADDRESS, signer) as IERC20;

    // 1. Check UnichainYieldVault connection
    const mainVault = await unichainVault.mainVault();
    console.log(`\n1. UnichainYieldVault Config:`);
    console.log(`   Address:            ${unichainVaultDep.address}`);
    console.log(`   Expected MainVault: ${yieldPortVaultDep.address}`);
    console.log(`   Actual MainVault:   ${mainVault}`);

    if (mainVault.toLowerCase() !== yieldPortVaultDep.address.toLowerCase()) {
        console.error("   ❌ GAP: UnichainYieldVault does not recognize YieldPortVault as mainVault!");
        // Attempt fix?
    } else {
        console.log("   ✅ Connection OK");
    }

    // 2. Check YieldPortVault configuration
    console.log(`\n2. YieldPortVault Config:`);
    const vault0 = await yieldPortVault.vaults(0);
    console.log(`   Vault[0] (Unichain) Address: ${vault0.vaultAddress}`);

    if (vault0.vaultAddress.toLowerCase() !== unichainVaultDep.address.toLowerCase()) {
        console.error("   ❌ GAP: YieldPortVault does not have correct UnichainYieldVault address!");
    } else {
        console.log("   ✅ Connection OK");
    }

    // 3. User Allowance
    console.log(`\n3. User Config:`);
    const allowance = await usdc.allowance(deployer, yieldPortVaultDep.address);
    console.log(`   User (${deployer}) Allowance to YieldPortVault: ${ethers.formatUnits(allowance, 6)} USDC`);

    // 4. Deployment Logic Check
    console.log(`\n4. Auto-Deploy Logic Check:`);
    const bestVault = await yieldPortVault.getBestVault();
    console.log(`   Best Vault Chain: ${bestVault.chainName} (ID: ${bestVault.chainId})`);
    console.log(`   Current APY:      ${bestVault.apy}`);

    console.log("=".repeat(60));
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
