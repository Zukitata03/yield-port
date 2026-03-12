import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    const vaultDep = await deployments.get("YieldPortVault");

    await deploy("Guardian", {
        from: deployer,
        args: [vaultDep.address],
        log: true,
        autoMine: true,
    });
};
deploy.tags = ["Guardian"];
deploy.dependencies = ["YieldPortVault"];
export default deploy;
