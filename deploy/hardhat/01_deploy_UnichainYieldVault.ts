import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    // Deploy UnichainYieldVault with deployer as temporary mainVault
    const usdc = await deployments.get("USDC");

    await deploy("UnichainYieldVault", {
        from: deployer,
        args: [usdc.address, deployer], // deployer as temp mainVault
        log: true,
        autoMine: true,
    });
};
deploy.tags = ["UnichainYieldVault"];
deploy.dependencies = ["mock"];
export default deploy;
