import { ethers, deployments } from "hardhat";

/**
 * Cross-Chain Integration Test — Across Test SpokePools (Sepolia)
 *
 * This script:
 * 1. Mints WETH1 by wrapping ETH (via deposit())
 * 2. Deposits WETH1 into YieldPortVault
 * 3. Triggers auto-deploy → _bridgeToVault() → SpokePool1.depositV3()
 * 4. Verifies the V3FundsDeposited event from SpokePool1
 *
 * Run: npx hardhat run scripts/test_crosschain_sepolia.ts --network sepolia
 */

// ============================================================
//                    CONSTANTS
// ============================================================

const SPOKE_POOL_1 = "0x1755DD08108095C48509F5C91e071e0cb62eb27a";
const WETH_1 = "0x43f133FE6fDFA17c417695c476447dc2a449Ba5B";
const WETH_2 = "0x5b3acAADE6c53eFCD113dCa116F71312f2df666d";
const REMOTE_CHAIN_ID = 11155112;

// Minimal WETH ABI for deposit (wrap ETH)
const WETH_ABI = [
    "function deposit() external payable",
    "function balanceOf(address) external view returns (uint256)",
    "function approve(address spender, uint256 amount) external returns (bool)",
    "function allowance(address owner, address spender) external view returns (uint256)",
];

// SpokePool V3FundsDeposited event ABI
const SPOKE_POOL_ABI = [
    "event V3FundsDeposited(address inputToken, address outputToken, uint256 inputAmount, uint256 outputAmount, uint256 destinationChainId, uint32 indexed depositId, uint32 quoteTimestamp, uint32 fillDeadline, uint32 exclusivityDeadline, address indexed depositor, address recipient, address exclusiveRelayer, bytes message)",
];

// Test amount: 0.001 ETH (small for testing)
const TEST_AMOUNT = ethers.parseEther("0.001");

async function main() {
    const [deployer] = await ethers.getSigners();
    const deployerAddr = await deployer.getAddress();

    console.log("\n" + "=".repeat(60));
    console.log("🧪 Cross-Chain Integration Test (Across Test SpokePools)");
    console.log("=".repeat(60));
    console.log("Deployer:", deployerAddr);
    console.log("Network chainId:", (await ethers.provider.getNetwork()).chainId.toString());
    console.log("");

    // --- Check deployer ETH balance ---
    const ethBalance = await ethers.provider.getBalance(deployerAddr);
    console.log("ETH Balance:", ethers.formatEther(ethBalance), "ETH");
    if (ethBalance < TEST_AMOUNT + ethers.parseEther("0.005")) {
        console.error("❌ Insufficient ETH. Need at least 0.006 ETH (0.001 for WETH + gas)");
        process.exit(1);
    }

    // --- Get deployed contracts ---
    let vaultAddress: string;
    try {
        const vaultDep = await deployments.get("YieldPortVault");
        vaultAddress = vaultDep.address;
    } catch {
        console.error("❌ YieldPortVault not deployed on this network.");
        console.error("   Run first: npx hardhat deploy --network sepolia");
        process.exit(1);
    }

    const vault = await ethers.getContractAt("YieldPortVault", vaultAddress, deployer);
    const weth1 = new ethers.Contract(WETH_1, WETH_ABI, deployer);
    const spokePool = new ethers.Contract(SPOKE_POOL_1, SPOKE_POOL_ABI, deployer);

    console.log("\n📋 Contract Addresses:");
    console.log("   YieldPortVault:", vaultAddress);
    console.log("   SpokePool1:   ", SPOKE_POOL_1);
    console.log("   WETH1:        ", WETH_1);
    console.log("   WETH2:        ", WETH_2);

    // --- Step 1: Check current vault config ---
    console.log("\n--- Step 1: Checking vault configuration ---");
    const [chainNames, amounts, apys] = await vault.getAllocations();
    for (let i = 0; i < chainNames.length; i++) {
        console.log(`  Vault[${i}]: ${chainNames[i]} | APY: ${apys[i]} bps | Allocated: ${ethers.formatEther(amounts[i])}`);
    }

    const spokePoolAddr = await vault.spokePool();
    const usdcBaseAddr = await vault.usdcBase();
    console.log("  SpokePool configured:", spokePoolAddr);
    console.log("  Remote output token: ", usdcBaseAddr);

    // Verify config matches expectations
    if (spokePoolAddr.toLowerCase() !== SPOKE_POOL_1.toLowerCase()) {
        console.error("❌ SpokePool mismatch! Expected:", SPOKE_POOL_1);
        process.exit(1);
    }

    // --- Step 2: Ensure remote vault has higher APY ---
    console.log("\n--- Step 2: Setting APYs (remote > local to trigger bridging) ---");
    try {
        const tx0a = await vault.setMockAPY(0, 300);  // Local: 3%
        await tx0a.wait(2);
        const tx0b = await vault.setMockAPY(1, 800);  // Remote: 8%
        await tx0b.wait(2);
        console.log("  ✅ APYs set: Local=300bps, Remote=800bps");
    } catch (e: any) {
        console.log("  ⚠️  APY already set or not owner:", e.reason || e.message);
    }

    // --- Step 3: Mint WETH1 by wrapping ETH ---
    console.log("\n--- Step 3: Minting WETH1 (wrapping ETH) ---");
    const wethBalanceBefore = await weth1.balanceOf(deployerAddr);
    console.log("  WETH1 balance before:", ethers.formatEther(wethBalanceBefore));

    const mintTx = await deployer.sendTransaction({
        to: WETH_1,
        value: TEST_AMOUNT,
        data: weth1.interface.encodeFunctionData("deposit"),
    });
    await mintTx.wait(2);

    const wethBalanceAfter = await weth1.balanceOf(deployerAddr);
    console.log("  WETH1 balance after: ", ethers.formatEther(wethBalanceAfter));
    console.log("  ✅ Minted", ethers.formatEther(TEST_AMOUNT), "WETH1");

    // --- Step 4: Approve WETH1 for YieldPortVault ---
    console.log("\n--- Step 4: Approving WETH1 for YieldPortVault ---");
    const approveTx = await weth1.approve(vaultAddress, TEST_AMOUNT);
    await approveTx.wait(2);
    const allowance = await weth1.allowance(deployerAddr, vaultAddress);
    console.log("  ✅ Allowance:", ethers.formatEther(allowance), "WETH1");

    // --- Step 5: Deposit into YieldPortVault ---
    console.log("\n--- Step 5: Depositing into YieldPortVault ---");
    console.log("  This should trigger _bridgeToVault() → SpokePool1.depositV3()");

    const depositTx = await vault.deposit(TEST_AMOUNT, deployerAddr);
    const receipt = await depositTx.wait(2);

    console.log("  ✅ Deposit tx hash:", receipt!.hash);
    console.log("  Gas used:", receipt!.gasUsed.toString());

    // --- Step 6: Parse V3FundsDeposited event ---
    console.log("\n--- Step 6: Parsing V3FundsDeposited event ---");

    // Look for the event in the receipt logs
    let found = false;
    for (const log of receipt!.logs) {
        try {
            const parsed = spokePool.interface.parseLog({
                topics: log.topics as string[],
                data: log.data,
            });
            if (parsed && parsed.name === "V3FundsDeposited") {
                found = true;
                console.log("  🎉 V3FundsDeposited EVENT FOUND!");
                console.log("  ─────────────────────────────────");
                console.log("  inputToken:         ", parsed.args.inputToken);
                console.log("  outputToken:        ", parsed.args.outputToken);
                console.log("  inputAmount:        ", ethers.formatEther(parsed.args.inputAmount), "WETH");
                console.log("  outputAmount:       ", ethers.formatEther(parsed.args.outputAmount), "WETH");
                console.log("  destinationChainId: ", parsed.args.destinationChainId.toString());
                console.log("  depositId:          ", parsed.args.depositId.toString());
                console.log("  depositor:          ", parsed.args.depositor);
                console.log("  recipient:          ", parsed.args.recipient);
                console.log("  quoteTimestamp:      ", parsed.args.quoteTimestamp.toString());
                console.log("  fillDeadline:        ", parsed.args.fillDeadline.toString());
                console.log("  exclusiveRelayer:    ", parsed.args.exclusiveRelayer);
                console.log("  ─────────────────────────────────");

                // Validate key params
                const checks = [
                    {
                        name: "inputToken is WETH1",
                        pass: parsed.args.inputToken.toLowerCase() === WETH_1.toLowerCase(),
                    },
                    {
                        name: "outputToken is WETH2",
                        pass: parsed.args.outputToken.toLowerCase() === WETH_2.toLowerCase(),
                    },
                    {
                        name: "destinationChainId is 11155112",
                        pass: parsed.args.destinationChainId.toString() === REMOTE_CHAIN_ID.toString(),
                    },
                    {
                        name: "depositor is YieldPortVault",
                        pass: parsed.args.depositor.toLowerCase() === vaultAddress.toLowerCase(),
                    },
                    {
                        name: "inputAmount matches deposit",
                        pass: parsed.args.inputAmount === TEST_AMOUNT,
                    },
                ];

                console.log("\n  📊 Validation:");
                let allPassed = true;
                for (const check of checks) {
                    const icon = check.pass ? "✅" : "❌";
                    console.log(`    ${icon} ${check.name}`);
                    if (!check.pass) allPassed = false;
                }

                if (allPassed) {
                    console.log("\n  🎉🎉🎉 ALL CHECKS PASSED! Cross-chain intent sent successfully!");
                } else {
                    console.log("\n  ⚠️  Some checks failed — review the parameters above");
                }
            }
        } catch {
            // Not our event, skip
        }
    }

    if (!found) {
        console.log("  ⚠️  V3FundsDeposited event NOT found in receipt!");
        console.log("  Possible reasons:");
        console.log("    - Remote APY was not higher than local (deposit went to local vault)");
        console.log("    - SpokePool address mismatch");
        console.log("    - Vault not configured properly");
        console.log("");
        console.log("  Checking where funds went...");
        const [, amountsAfter] = await vault.getAllocations();
        for (let i = 0; i < amountsAfter.length; i++) {
            console.log(`    Vault[${i}] allocated: ${ethers.formatEther(amountsAfter[i])}`);
        }
    }

    // --- Final state ---
    console.log("\n--- Final State ---");
    const sharesBalance = await vault.balanceOf(deployerAddr);
    console.log("  ypWETH shares:", ethers.formatEther(sharesBalance));
    console.log("  Total assets: ", ethers.formatEther(await vault.totalAssets()));
    const [, finalAmounts] = await vault.getAllocations();
    for (let i = 0; i < finalAmounts.length; i++) {
        console.log(`  Vault[${i}] allocated: ${ethers.formatEther(finalAmounts[i])}`);
    }

    console.log("\n" + "=".repeat(60));
    console.log("✅ Cross-chain integration test complete!");
    console.log("=".repeat(60));
    console.log("\n🔗 Verify on Etherscan:");
    console.log(`   https://sepolia.etherscan.io/tx/${receipt!.hash}`);
    console.log(`   https://sepolia.etherscan.io/address/${SPOKE_POOL_1}#events`);
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error("❌ Script failed:", error);
        process.exit(1);
    });
