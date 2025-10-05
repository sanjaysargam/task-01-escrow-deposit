import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccountInstruction,
  mintTo,
  getAssociatedTokenAddress,
  createInitializeMintInstruction,
  MINT_SIZE,
  getMinimumBalanceForRentExemptMint,
} from '@solana/spl-token';
import {
  loadConfig,
  loadWallet,
  requestAirdropIfNeeded,
  getOrCreateAssociatedTokenAccount,
  getOrCreateVaultTokenAccount,
  deriveVaultPDA,
  logAccountDetails,
  formatTokenAmount,
  saveConfig,
} from './utils';

/**
 * Setup script for the Solana vault deposit program
 * This script:
 * 1. Connects to Solana devnet
 * 2. Loads the user's wallet
 * 3. Requests airdrop if needed
 * 4. Creates a test SPL token (or uses existing)
 * 5. Mints test tokens to the user's wallet
 * 6. Sets up vault token account
 * 7. Displays all relevant addresses
 */
async function main(): Promise<void> {
  console.log('🚀 Starting Solana Vault Setup...\n');

  try {
    // Load configuration
    const config = loadConfig();
    console.log(`🌐 Connecting to: ${config.rpcEndpoint}`);
    console.log(`📋 Program ID: ${config.programId.toBase58()}\n`);

    // Create connection
    const connection = new Connection(config.rpcEndpoint, 'confirmed');

    // Load wallet
    console.log(`🔐 Loading wallet from: ${config.walletPath}`);
    const wallet = loadWallet(config.walletPath);
    console.log(`👤 Wallet address: ${wallet.publicKey.toBase58()}\n`);

    // Check SOL balance and request airdrop if needed
    await requestAirdropIfNeeded(connection, wallet.publicKey);

    // Derive vault PDA
    const [vaultPDA, vaultBump] = deriveVaultPDA(wallet.publicKey, config.programId);
    console.log(`\n🏦 Vault PDA: ${vaultPDA.toBase58()}`);
    console.log(`🔢 Vault Bump: ${vaultBump}\n`);

    let tokenMint: PublicKey;

    // Create or use existing token mint
    if (config.tokenMintAddress) {
      tokenMint = config.tokenMintAddress;
      console.log(`🪙 Using existing token mint: ${tokenMint.toBase58()}`);
    } else {
      console.log(`🏭 Creating new test token mint...`);

      // Create mint keypair
      const mintKeypair = Keypair.generate();

      // Get minimum balance for mint account
      const mintRent = await getMinimumBalanceForRentExemptMint(connection);

      // Create mint account
      const createMintAccountInstruction = SystemProgram.createAccount({
        fromPubkey: wallet.publicKey,
        newAccountPubkey: mintKeypair.publicKey,
        space: MINT_SIZE,
        lamports: mintRent,
        programId: TOKEN_PROGRAM_ID,
      });

      // Initialize mint
      const initializeMintInstruction = createInitializeMintInstruction(
        mintKeypair.publicKey,
        6, // 6 decimals (like USDC)
        wallet.publicKey, // mint authority
        wallet.publicKey, // freeze authority
        TOKEN_PROGRAM_ID
      );

      const transaction = new Transaction()
        .add(createMintAccountInstruction)
        .add(initializeMintInstruction);

      const signature = await sendAndConfirmTransaction(
        connection,
        transaction,
        [wallet, mintKeypair]
      );

      tokenMint = mintKeypair.publicKey;
      console.log(`✅ Token mint created: ${tokenMint.toBase58()}`);
      console.log(`📝 Creation transaction: ${signature}`);
      console.log(`🔗 Explorer: https://explorer.solana.com/tx/${signature}?cluster=devnet\n`);
    }

    // Create user's associated token account
    console.log(`📝 Setting up user token account...`);
    const userTokenAccount = await getOrCreateAssociatedTokenAccount(
      connection,
      wallet,
      tokenMint,
      wallet.publicKey
    );

    // Create vault's token account (handling PDA constraints)
    console.log(`📝 Setting up vault token account...`);
    const vaultTokenAccount = await getOrCreateVaultTokenAccount(
      connection,
      wallet,
      tokenMint,
      vaultPDA
    );

    // Mint test tokens to user's account
    const mintAmount = 10 * config.defaultDepositAmount; // Mint 10x the default deposit amount
    console.log(`\n🏭 Minting ${formatTokenAmount(BigInt(mintAmount))} test tokens to user account...`);

    const mintSignature = await mintTo(
      connection,
      wallet,
      tokenMint,
      userTokenAccount,
      wallet,
      mintAmount
    );

    console.log(`✅ Tokens minted successfully!`);
    console.log(`📝 Mint transaction: ${mintSignature}`);
    console.log(`🔗 Explorer: https://explorer.solana.com/tx/${mintSignature}?cluster=devnet\n`);

    // Display all account details
    logAccountDetails(
      wallet.publicKey,
      vaultPDA,
      userTokenAccount,
      vaultTokenAccount,
      tokenMint
    );

    // Save token mint address to config.json
    console.log(`\n💾 Saving configuration...`);
    saveConfig({ tokenMintAddress: tokenMint.toBase58() });

    console.log(`📋 Token Mint Address: ${tokenMint.toBase58()}`);
    console.log(`✅ Configuration saved to config.json`);
    console.log(`\n✅ Setup completed successfully!`);
    console.log(`\n🎯 Next steps:`);
    console.log(`1. Run 'npm run deposit' to test the deposit functionality`);
    console.log(`2. Your token mint address is automatically saved and will be used for deposits`);

  } catch (error) {
    console.error(`❌ Setup failed:`, error);
    process.exit(1);
  }
}

// Run the setup
if (require.main === module) {
  main().catch((error) => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}