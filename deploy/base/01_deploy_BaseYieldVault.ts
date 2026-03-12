import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

// USDC on Base Sepolia (Circle)
const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
// Across SpokePool on Base Sepolia
const SPOKE_POOL_BASE_SEPOLIA = "0x82B564983aE7274c86695917BBf8C99ECb6F0F8F";
// USDC on Unichain Sepolia
const USDC_UNICHAIN_SEPOLIA = "0x31d0220469e10c4E71834a79b1f276d740d3768F";
// Unichain Sepolia chain ID
const UNICHAIN_CHAIN_ID = 1301;

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    // The hub vault address on Unichain — set after deploying on Unichain
    const hubVault = process.env.YIELD_PORT_VAULT_ADDRESS || deployer;

    console.log("\n🚀 Deploying BaseYieldVault to Base Sepolia...");
    console.log("Deployer:", deployer);
    console.log("Hub Vault:", hubVault);

    await deploy("BaseYieldVault", {
        from: deployer,
        args: [
            USDC_BASE_SEPOLIA,
            SPOKE_POOL_BASE_SEPOLIA,
            USDC_UNICHAIN_SEPOLIA,
            UNICHAIN_CHAIN_ID,
            hubVault,
        ],
        log: true,
        waitConfirmations: 2,
    });

    console.log("✅ BaseYieldVault deployed!");
    console.log("");
    console.log("📋 Next: Update YieldPortVault on Unichain with this BaseYieldVault address");
};
deploy.tags = ["BaseYieldVault"];
export default deploy;
