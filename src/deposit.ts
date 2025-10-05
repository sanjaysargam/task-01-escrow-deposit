import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import {
  loadConfig,
  loadWallet,
  deriveVaultPDA,
  getOrCreateAssociatedTokenAccount,
  getOrCreateVaultTokenAccount,
  getTokenBalance,
  formatTokenAmount,
  createDepositInstructionData,
  logTransactionDetails,
  logAccountDetails,
  validateAccounts,
  checkSolBalance,
} from './utils';

/**
 * Main deposit script for the Solana vault program
 * This script:
 * 1. Connects to Solana devnet
 * 2. Loads the user's wallet and configuration
 * 3. Derives the vault PDA
 * 4. Sets up token accounts
 * 5. Builds and sends the deposit instruction
 * 6. Confirms the transaction and displays results
 */
async function main(customAmount?: number): Promise<void> {
  console.log('🚀 Starting Solana Vault Deposit...\n');

  try {
    // Load configuration
    const config = loadConfig();

    if (!config.tokenMintAddress) {
      console.error('❌ Token mint not configured. Please run setup first to create a token mint and save it to config.json.');
      process.exit(1);
    }

    console.log(`🌐 Connecting to: ${config.rpcEndpoint}`);
    console.log(`📋 Program ID: ${config.programId.toBase58()}`);
    console.log(`🪙 Token Mint: ${config.tokenMintAddress.toBase58()}\n`);

    // Create connection
    const connection = new Connection(config.rpcEndpoint, 'confirmed');

    // Load wallet
    console.log(`🔐 Loading wallet from: ${config.walletPath}`);
    const wallet = loadWallet(config.walletPath);
    console.log(`👤 Wallet address: ${wallet.publicKey.toBase58()}\n`);

    // Check SOL balance
    const solBalance = await checkSolBalance(connection, wallet.publicKey, 0.01 * LAMPORTS_PER_SOL);
    if (!solBalance.sufficient) {
      console.error(`❌ Insufficient SOL balance. Current: ${solBalance.balance / LAMPORTS_PER_SOL} SOL, Required: ~0.01 SOL`);
      console.log('💡 Run the setup script first to request an airdrop.');
      process.exit(1);
    }
    console.log(`✅ SOL balance: ${solBalance.balance / LAMPORTS_PER_SOL} SOL\n`);

    // Derive vault PDA
    const [vaultPDA, vaultBump] = deriveVaultPDA(wallet.publicKey, config.programId);
    console.log(`🏦 Vault PDA: ${vaultPDA.toBase58()}`);
    console.log(`🔢 Vault Bump: ${vaultBump}\n`);

    // Get or create user's token account
    console.log(`📝 Setting up user token account...`);
    const userTokenAccount = await getOrCreateAssociatedTokenAccount(
      connection,
      wallet,
      config.tokenMintAddress,
      wallet.publicKey
    );

    // Get or create vault's token account
    console.log(`📝 Setting up vault token account...`);
    const vaultTokenAccount = await getOrCreateVaultTokenAccount(
      connection,
      wallet,
      config.tokenMintAddress,
      vaultPDA
    );

    // Validate accounts
    console.log(`\n🔍 Validating accounts...`);
    await validateAccounts(
      connection,
      userTokenAccount,
      vaultTokenAccount,
      vaultPDA,
      config.tokenMintAddress
    );

    // Check user token balance
    const userTokenBalance = await getTokenBalance(connection, userTokenAccount);
    console.log(`💰 User token balance: ${formatTokenAmount(userTokenBalance)} tokens`);

    if (userTokenBalance < BigInt(config.defaultDepositAmount)) {
      console.error(`❌ Insufficient token balance. Current: ${formatTokenAmount(userTokenBalance)}, Required: ${formatTokenAmount(BigInt(config.defaultDepositAmount))}`);
      console.log('💡 Run the setup script first to mint test tokens.');
      process.exit(1);
    }

    // Get initial vault balance
    const initialVaultBalance = await getTokenBalance(connection, vaultTokenAccount);
    console.log(`🏛️  Vault token balance: ${formatTokenAmount(initialVaultBalance)} tokens\n`);

    // Display account details
    logAccountDetails(
      wallet.publicKey,
      vaultPDA,
      userTokenAccount,
      vaultTokenAccount,
      config.tokenMintAddress
    );

    // Create deposit instruction data
    const depositAmount = customAmount || config.defaultDepositAmount;
    console.log(`\n💸 Preparing to deposit ${formatTokenAmount(BigInt(depositAmount))} tokens...\n`);

    const instructionData = createDepositInstructionData(depositAmount);

    // Create the deposit instruction
    const depositInstruction = new TransactionInstruction({
      programId: config.programId,
      keys: [
        {
          pubkey: userTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        {
          pubkey: vaultTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        {
          pubkey: wallet.publicKey,
          isSigner: true,
          isWritable: false,
        },
        {
          pubkey: TOKEN_PROGRAM_ID,
          isSigner: false,
          isWritable: false,
        },
      ],
      data: instructionData,
    });

    console.log(`📋 Instruction Details:`);
    console.log(`   Discriminator: 0 (deposit)`);
    console.log(`   Amount: ${depositAmount} (${formatTokenAmount(BigInt(depositAmount))} tokens)`);
    console.log(`   Accounts:`);
    console.log(`     1. Sender Token Account: ${userTokenAccount.toBase58()} (writable)`);
    console.log(`     2. Vault Token Account: ${vaultTokenAccount.toBase58()} (writable)`);
    console.log(`     3. Authority/Payer: ${wallet.publicKey.toBase58()} (signer)`);
    console.log(`     4. Token Program: ${TOKEN_PROGRAM_ID.toBase58()}`);

    // Create and send transaction
    console.log(`\n📤 Sending transaction...`);
    const transaction = new Transaction().add(depositInstruction);

    const signature = await sendAndConfirmTransaction(
      connection,
      transaction,
      [wallet],
      {
        skipPreflight: false,
        preflightCommitment: 'confirmed',
        commitment: 'confirmed',
      }
    );

    // Log transaction success
    logTransactionDetails(signature, 'devnet');

    // Check final balances
    console.log(`\n📊 Final Balances:`);
    const finalUserBalance = await getTokenBalance(connection, userTokenAccount);
    const finalVaultBalance = await getTokenBalance(connection, vaultTokenAccount);

    console.log(`👤 User token balance: ${formatTokenAmount(finalUserBalance)} tokens`);
    console.log(`🏛️  Vault token balance: ${formatTokenAmount(finalVaultBalance)} tokens`);

    // Calculate changes
    const userBalanceChange = finalUserBalance - userTokenBalance;
    const vaultBalanceChange = finalVaultBalance - initialVaultBalance;

    console.log(`\n📈 Balance Changes:`);
    console.log(`👤 User: ${userBalanceChange >= 0 ? '+' : ''}${formatTokenAmount(userBalanceChange)} tokens`);
    console.log(`🏛️  Vault: ${vaultBalanceChange >= 0 ? '+' : ''}${formatTokenAmount(vaultBalanceChange)} tokens`);

    // Verify the deposit was successful
    if (vaultBalanceChange === BigInt(depositAmount) && userBalanceChange === -BigInt(depositAmount)) {
      console.log(`\n✅ Deposit successful! ${formatTokenAmount(BigInt(depositAmount))} tokens transferred to vault.`);
    } else {
      console.log(`\n⚠️  Balance changes don't match expected deposit amount. Please verify the transaction.`);
    }

  } catch (error) {
    console.error(`\n❌ Deposit failed:`, error);

    // Provide helpful error messages for common issues
    if (error instanceof Error) {
      if (error.message.includes('0x1')) {
        console.log(`💡 Error 0x1 usually means insufficient funds or account doesn't exist.`);
      } else if (error.message.includes('0x3')) {
        console.log(`💡 Error 0x3 usually means the account owner is incorrect.`);
      } else if (error.message.includes('InvalidAccountData')) {
        console.log(`💡 Invalid account data - check that all accounts are properly initialized.`);
      } else if (error.message.includes('InvalidInstructionData')) {
        console.log(`💡 Invalid instruction data - check the amount format and discriminator.`);
      }
    }

    process.exit(1);
  }
}

// Handle command line arguments
function parseArgs(): { amount?: number } {
  const args = process.argv.slice(2);
  const result: { amount?: number } = {};

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--amount' && args[i + 1]) {
      const amount = parseInt(args[i + 1]);
      if (!isNaN(amount) && amount > 0) {
        result.amount = amount;
      } else {
        console.error('❌ Invalid amount. Must be a positive integer.');
        process.exit(1);
      }
      i++; // Skip next argument
    } else if (args[i] === '--help' || args[i] === '-h') {
      console.log(`
Solana Vault Deposit Script

Usage: npm run deposit [options]

Options:
  --amount <number>    Amount to deposit (default: 1000000)
  --help, -h          Show this help message

Examples:
  npm run deposit                 # Deposit default amount
  npm run deposit -- --amount 500000  # Deposit 0.5 tokens (assuming 6 decimals)
      `);
      process.exit(0);
    }
  }

  return result;
}

// Run the deposit
if (require.main === module) {
  const args = parseArgs();

  main(args.amount).catch((error) => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}