import { ethers, deployments, getNamedAccounts } from "hardhat";
import { YieldPortVault, UnichainYieldVault, IERC20 } from "../typechain-types";

async function main() {
    console.log("\n🔍 Debugging Network State...");
    console.log("=".repeat(60));

    const { deployer } = await getNamedAccounts();
    const signers = await ethers.getSigners();
    // Try to use a different signer if available, else just query
    const viewer = signers[0];

    // Get Contract Deployments
    const yieldPortVaultDep = await deployments.get("YieldPortVault");
    const unichainVaultDep = await deployments.get("UnichainYieldVault");

    console.log(`YieldPortVault:   ${yieldPortVaultDep.address}`);
    console.log(`UnichainVault:    ${unichainVaultDep.address}`);
    console.log(`Deployer:         ${deployer}`);

    // Connect
    const yieldPortVault = await ethers.getContractAt("YieldPortVault", yieldPortVaultDep.address, viewer) as YieldPortVault;
    const unichainVault = await ethers.getContractAt("UnichainYieldVault", unichainVaultDep.address, viewer) as UnichainYieldVault;

    // 1. Check Ownership & Permissions
    console.log("\n🔐 Ownership & Permissions:");
    const ypOwner = await yieldPortVault.owner();
    console.log(`   YieldPortVault Owner: ${ypOwner} ${ypOwner === deployer ? "✅ (Correct)" : "❌ (Mismatch)"}`);

    const uvMainVault = await unichainVault.mainVault();
    console.log(`   UnichainVault mainVault: ${uvMainVault}`);
    console.log(`   Expected:                ${yieldPortVaultDep.address}`);
    console.log(`   Match?                   ${uvMainVault === yieldPortVaultDep.address ? "✅" : "❌ (OnlyMainVault error likely)"}`);

    // 2. Check Vault Configuration & APY
    console.log("\n⚙️  Vault Configuration:");
    const vaultCount = await yieldPortVault.getVaultCount();
    console.log(`   Configured Vaults: ${vaultCount}`);

    const [names, amounts, apys] = await yieldPortVault.getAllocations();
    let bestIndex = -1;
    let maxApy = -1n;

    for (let i = 0; i < names.length; i++) {
        console.log(`   [${i}] ${names[i]}: APY ${apys[i]} (basis count) | Allocated: ${ethers.formatUnits(amounts[i], 6)} USDC`);
        if (apys[i] > maxApy) {
            maxApy = apys[i];
            bestIndex = i;
        }
    }

    // 3. Routing Analysis
    console.log("\n🛣️  Routing Analysis:");
    if (bestIndex === -1) {
        console.log("   ⚠️ No vaults configured.");
    } else {
        const bestName = names[bestIndex];
        console.log(`   Best Yield is on: ${bestName} (${apys[bestIndex]} bps)`);

        if (bestName === "Unichain") {
            console.log("   👉 Deposit Strategy: Local Vault (Safe)");
        } else {
            console.log("   👉 Deposit Strategy: Bridge to Remote (Risk of stuck funds)");
        }
    }

    // 4. Check SpokePool & Relay Fee (for bridging)
    const spokePool = await yieldPortVault.spokePool();
    const usdcBase = await yieldPortVault.usdcBase();
    console.log(`   SpokePool: ${spokePool}`);
    console.log(`   Remote Token: ${usdcBase}`);

}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
