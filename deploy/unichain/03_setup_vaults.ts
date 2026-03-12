import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deployer } = await getNamedAccounts();

    const unichainVaultDep = await deployments.get("UnichainYieldVault");
    const yieldPortVaultDep = await deployments.get("YieldPortVault");

    const signer = await hre.ethers.getSigner(deployer);

    console.log("\n🔧 Setting up vault connections...");

    // 1. Transfer UnichainYieldVault mainVault from deployer → YieldPortVault
    const unichainVault = await hre.ethers.getContractAt(
        "UnichainYieldVault",
        unichainVaultDep.address,
        signer
    );

    const currentMainVault = await unichainVault.mainVault();
    if (currentMainVault.toLowerCase() === deployer.toLowerCase()) {
        const tx1 = await unichainVault.setMainVault(yieldPortVaultDep.address);
        await tx1.wait(2);
        console.log("  ✅ UnichainYieldVault.mainVault → YieldPortVault");
    } else {
        console.log("  ⏭️  UnichainYieldVault.mainVault already set");
    }

    // 2. Set vault addresses in YieldPortVault
    const yieldPortVault = await hre.ethers.getContractAt(
        "YieldPortVault",
        yieldPortVaultDep.address,
        signer
    );

    const vault0 = await yieldPortVault.vaults(0);
    if (vault0.vaultAddress === "0x0000000000000000000000000000000000000000") {
        // BaseYieldVault not deployed yet — use placeholder
        // Update this after deploying BaseYieldVault on Base Sepolia
        const baseVaultPlaceholder = "0x0000000000000000000000000000000000000001";
        const tx2 = await yieldPortVault.setVaultAddresses(
            unichainVaultDep.address,
            baseVaultPlaceholder
        );
        await tx2.wait(2);
        console.log("  ✅ YieldPortVault vault addresses configured");
        console.log("     UnichainYieldVault:", unichainVaultDep.address);
        console.log("     BaseYieldVault: placeholder (deploy on Base Sepolia later)");
    } else {
        console.log("  ⏭️  Vault addresses already set");
    }

    console.log("\n" + "=".repeat(60));
    console.log("🎉 DEPLOYMENT COMPLETE — Unichain Sepolia");
    console.log("=".repeat(60));
    console.log("");
    console.log("📋 Contract Addresses:");
    console.log("   YieldPortVault (ypUSDC): ", yieldPortVaultDep.address);
    console.log("   UnichainYieldVault:      ", unichainVaultDep.address);
    console.log("");
    console.log("📋 FE Integration Constants:");
    console.log("   USDC:                     0x31d0220469e10c4E71834a79b1f276d740d3768F");
    console.log("   Chain ID:                 1301 (Unichain Sepolia)");
    console.log("   RPC:                      https://sepolia.unichain.org");
    console.log("");
    console.log("📋 Next Steps:");
    console.log("   1. Get testnet USDC from https://faucet.circle.com/");
    console.log("   2. Copy addresses above into your FE config");
    console.log("   3. Users can deposit()/withdraw() on YieldPortVault");
    console.log("=".repeat(60));
};
deploy.tags = ["setup"];
deploy.dependencies = ["UnichainYieldVault", "YieldPortVault"];
deploy.runAtTheEnd = true;
export default deploy;
