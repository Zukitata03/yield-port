import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

// ============================================================
// Across Test SpokePool Deployment (Sepolia)
// ============================================================
// Both SpokePools are on Sepolia. SpokePool2 has a distinct
// chainId (11155112) for realistic deposit parameters.
//
// SpokePool1 → hub side (our YieldPortVault lives here)
// SpokePool2 → simulated remote chain (destination for bridges)
// ============================================================

// SpokePool1 — "hub chain" SpokePool on Sepolia
const SPOKE_POOL_1 = "0x1755DD08108095C48509F5C91e071e0cb62eb27a";
// Vanilla WETH associated with SpokePool1 (acts as our "USDC" for testing)
const WETH_1 = "0x43f133FE6fDFA17c417695c476447dc2a449Ba5B";

// Vanilla WETH associated with SpokePool2 — output token on "remote chain"
const WETH_2 = "0x5b3acAADE6c53eFCD113dCa116F71312f2df666d";
// Simulated remote chainId
const REMOTE_CHAIN_ID = 11155112;

const deploy: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
    const { deployments, getNamedAccounts } = hre;
    const { deploy } = deployments;
    const { deployer } = await getNamedAccounts();

    console.log("\n" + "=".repeat(60));
    console.log("🚀 Deploying YieldPort to Sepolia (Across Test SpokePools)");
    console.log("=".repeat(60));
    console.log("Deployer:", deployer);
    console.log("");

    // --- 1. Deploy UnichainYieldVault (local vault) ---
    console.log("📦 Step 1: Deploying local vault (UnichainYieldVault)...");
    const localVaultResult = await deploy("UnichainYieldVault", {
        from: deployer,
        args: [WETH_1, deployer], // WETH1 as asset, deployer as initial mainVault
        log: true,
        waitConfirmations: 2,
    });
    console.log("  ✅ UnichainYieldVault:", localVaultResult.address);

    // --- 2. Deploy YieldPortVault (hub vault) ---
    console.log("\n📦 Step 2: Deploying YieldPortVault...");
    const hubVaultResult = await deploy("YieldPortVault", {
        from: deployer,
        args: [
            WETH_1,          // asset (WETH1 acts as "USDC")
            SPOKE_POOL_1,    // Across SpokePool1
            WETH_2,          // output token for remote bridge (WETH2)
        ],
        log: true,
        waitConfirmations: 2,
    });
    console.log("  ✅ YieldPortVault:", hubVaultResult.address);

    // --- 3. Wire up vaults ---
    console.log("\n🔧 Step 3: Wiring vault connections...");
    const signer = await hre.ethers.getSigner(deployer);

    // 3a. Transfer UnichainYieldVault mainVault → YieldPortVault
    const localVault = await hre.ethers.getContractAt(
        "UnichainYieldVault",
        localVaultResult.address,
        signer
    );
    const currentMainVault = await localVault.mainVault();
    if (currentMainVault.toLowerCase() === deployer.toLowerCase()) {
        const tx1 = await localVault.setMainVault(hubVaultResult.address);
        await tx1.wait(2);
        console.log("  ✅ UnichainYieldVault.mainVault → YieldPortVault");
    } else {
        console.log("  ⏭️  UnichainYieldVault.mainVault already set");
    }

    // 3b. Set vault addresses on YieldPortVault
    const hubVault = await hre.ethers.getContractAt(
        "YieldPortVault",
        hubVaultResult.address,
        signer
    );

    const vault0 = await hubVault.vaults(0);
    if (vault0.vaultAddress === "0x0000000000000000000000000000000000000000") {
        // Use placeholder for remote vault (we can't deploy on "remote chain" since
        // both SpokePools are on Sepolia — use a placeholder address)
        const remoteVaultPlaceholder = "0x0000000000000000000000000000000000000002";
        const tx2 = await hubVault.setVaultAddresses(
            localVaultResult.address,
            remoteVaultPlaceholder
        );
        await tx2.wait(2);
        console.log("  ✅ YieldPortVault vault addresses set");
    } else {
        console.log("  ⏭️  Vault addresses already set");
    }

    // 3c. Update remote vault config to use Across test chainId
    const vault1 = await hubVault.vaults(1);
    if (vault1.chainId !== BigInt(REMOTE_CHAIN_ID)) {
        try {
            const tx3 = await hubVault.setRemoteVaultConfig(
                REMOTE_CHAIN_ID,
                "Sepolia-Remote",
                WETH_2
            );
            await tx3.wait(2);
            console.log("  ✅ Remote vault config updated (chainId:", REMOTE_CHAIN_ID, ")");
        } catch (e: any) {
            console.log("  ⚠️  setRemoteVaultConfig skipped:", e.reason || e.message);
        }
    } else {
        console.log("  ⏭️  Remote vault config already set");
    }

    // --- Summary ---
    console.log("\n" + "=".repeat(60));
    console.log("🎉 DEPLOYMENT COMPLETE — Sepolia (Across Test SpokePools)");
    console.log("=".repeat(60));
    console.log("");
    console.log("📋 Contract Addresses:");
    console.log("   YieldPortVault (ypWETH):  ", hubVaultResult.address);
    console.log("   UnichainYieldVault:       ", localVaultResult.address);
    console.log("");
    console.log("📋 Across Test Config:");
    console.log("   SpokePool1 (Hub):         ", SPOKE_POOL_1);
    console.log("   WETH1 (Input Token):      ", WETH_1);
    console.log("   WETH2 (Output Token):     ", WETH_2);
    console.log("   Remote ChainId:           ", REMOTE_CHAIN_ID);
    console.log("");
    console.log("📋 Next Steps:");
    console.log("   1. Run: npx hardhat run scripts/test_crosschain_sepolia.ts --network sepolia");
    console.log("   2. Check V3FundsDeposited event on Sepolia Etherscan");
    console.log("=".repeat(60));
};

deploy.tags = ["YieldPortVault-Sepolia"];
export default deploy;
