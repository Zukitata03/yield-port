import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    const vaultDep = await deployments.get("YieldPortVault");

    console.log("\n🚀 Deploying Guardian...");

    await deploy("Guardian", {
        from: deployer,
        args: [vaultDep.address],
        log: true,
        waitConfirmations: 2,
    });

    console.log("✅ Guardian deployed!");
};
deploy.tags = ["Guardian"];
deploy.dependencies = ["YieldPortVault"];
export default deploy;
