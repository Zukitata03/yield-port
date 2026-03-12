import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

// USDC on Unichain Sepolia (Circle)
const USDC_UNICHAIN_SEPOLIA = "0x31d0220469e10c4E71834a79b1f276d740d3768F";

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    console.log("\n🚀 Deploying UnichainYieldVault to Unichain Sepolia...");
    console.log("Deployer:", deployer);

    await deploy("UnichainYieldVault", {
        from: deployer,
        args: [USDC_UNICHAIN_SEPOLIA, deployer], 
        log: true,
        waitConfirmations: 2,
    });

    console.log("✅ UnichainYieldVault deployed!");
};
deploy.tags = ["UnichainYieldVault"];
export default deploy;
