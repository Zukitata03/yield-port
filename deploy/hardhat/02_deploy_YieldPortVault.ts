import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    const usdc = await deployments.get("USDC");

    // For local testing, use zero address for spokePool and usdcBase
    // These will be set properly for testnet deployments
    const mockSpokePool = await deployments.get("MockSpokePool");

    await deploy("YieldPortVault", {
        from: deployer,
        args: [
            usdc.address,
            mockSpokePool.address, // spokePool (MockSpokePool)
            usdc.address, // usdcBase (Using local USDC as mock destination token)
        ],
        log: true,
        autoMine: true,
    });
};
deploy.tags = ["YieldPortVault"];
deploy.dependencies = ["mock"];
export default deploy;
