import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";
import { ethers } from "hardhat";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deployer } = await getNamedAccounts();

    const unichainVaultDeployment = await deployments.get("UnichainYieldVault");
    const yieldPortVaultDeployment = await deployments.get("YieldPortVault");

    const signer = await hre.ethers.getSigner(deployer);

    // 1. Transfer UnichainYieldVault mainVault from deployer to YieldPortVault
    const unichainVault = await hre.ethers.getContractAt(
        "UnichainYieldVault",
        unichainVaultDeployment.address,
        signer
    );
    await unichainVault.setMainVault(yieldPortVaultDeployment.address);
    console.log("  → UnichainYieldVault.mainVault set to YieldPortVault");

    // 2. Set vault addresses in YieldPortVault
    const yieldPortVault = await hre.ethers.getContractAt(
        "YieldPortVault",
        yieldPortVaultDeployment.address,
        signer
    );
    await yieldPortVault.setVaultAddresses(
        unichainVaultDeployment.address,
        "0x0000000000000000000000000000000000000001" // Placeholder for BaseYieldVault
    );
    console.log("  → YieldPortVault vault addresses configured");

    console.log("\n=== SETUP COMPLETE ===");
    console.log("YieldPortVault:", yieldPortVaultDeployment.address);
    console.log("UnichainYieldVault:", unichainVaultDeployment.address);
};
deploy.tags = ["setup"];
deploy.dependencies = ["UnichainYieldVault", "YieldPortVault"];
deploy.runAtTheEnd = true;
export default deploy;
