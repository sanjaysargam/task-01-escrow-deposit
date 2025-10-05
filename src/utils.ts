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
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  createInitializeAccountInstruction,
  getAccount,
  TokenAccountNotFoundError,
  TokenInvalidAccountOwnerError,
} from '@solana/spl-token';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

/**
 * Configuration interface for the vault program
 */
export interface VaultConfig {
  rpcEndpoint: string;
  programId: PublicKey;
  walletPath: string;
  tokenMintAddress?: PublicKey;
  defaultDepositAmount: number;
}

/**
 * Saved configuration that persists between runs
 */
export interface SavedConfig {
  tokenMintAddress?: string;
}

/**
 * Load saved configuration from config.json
 */
export function loadSavedConfig(): SavedConfig {
  const configPath = path.join(process.cwd(), 'config.json');
  try {
    if (fs.existsSync(configPath)) {
      const configData = fs.readFileSync(configPath, 'utf8');
      return JSON.parse(configData);
    }
  } catch (error) {
    console.warn('Warning: Could not load config.json, using defaults');
  }
  return {};
}

/**
 * Save configuration to config.json
 */
export function saveConfig(config: SavedConfig): void {
  const configPath = path.join(process.cwd(), 'config.json');
  try {
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  } catch (error) {
    console.error('Error saving config.json:', error);
  }
}

/**
 * Load configuration with hardcoded defaults and saved values
 */
export function loadConfig(): VaultConfig {
  const savedConfig = loadSavedConfig();

  return {
    rpcEndpoint: 'https://api.devnet.solana.com',
    programId: new PublicKey('Q5v9W72xJaP3J39EnwhPm6LBgmUPTEkSQwtqgLFQaLw'),
    walletPath: path.join(os.homedir(), '.config', 'solana', 'id.json'),
    tokenMintAddress: savedConfig.tokenMintAddress ? new PublicKey(savedConfig.tokenMintAddress) : undefined,
    defaultDepositAmount: 1000000,
  };
}

/**
 * Load wallet keypair from filesystem
 */
export function loadWallet(walletPath: string): Keypair {
  try {
    // Expand tilde if present
    const expandedPath = walletPath.startsWith('~')
      ? path.join(os.homedir(), walletPath.slice(1))
      : walletPath;

    const secretKeyString = fs.readFileSync(expandedPath, 'utf8');
    const secretKey = Uint8Array.from(JSON.parse(secretKeyString));
    return Keypair.fromSecretKey(secretKey);
  } catch (error) {
    throw new Error(`Failed to load wallet from ${walletPath}: ${error}`);
  }
}

/**
 * Derive the vault PDA using the program's seeds
 */
export function deriveVaultPDA(authority: PublicKey, programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from('vault'), authority.toBuffer()],
    programId
  );
}

/**
 * Check if an account exists and has sufficient SOL balance
 */
export async function checkSolBalance(
  connection: Connection,
  publicKey: PublicKey,
  requiredLamports: number = 0.01 * LAMPORTS_PER_SOL
): Promise<{ balance: number; sufficient: boolean }> {
  try {
    const balance = await connection.getBalance(publicKey);
    return {
      balance,
      sufficient: balance >= requiredLamports,
    };
  } catch (error) {
    throw new Error(`Failed to check SOL balance: ${error}`);
  }
}

/**
 * Request airdrop if balance is insufficient
 */
export async function requestAirdropIfNeeded(
  connection: Connection,
  publicKey: PublicKey,
  requiredLamports: number = 0.1 * LAMPORTS_PER_SOL
): Promise<void> {
  const balanceInfo = await checkSolBalance(connection, publicKey, requiredLamports);

  if (!balanceInfo.sufficient) {
    console.log(`💰 Current SOL balance: ${balanceInfo.balance / LAMPORTS_PER_SOL} SOL`);
    console.log(`💰 Requesting airdrop of 1 SOL...`);

    try {
      const signature = await connection.requestAirdrop(publicKey, LAMPORTS_PER_SOL);
      await connection.confirmTransaction(signature);
      console.log(`✅ Airdrop successful: ${signature}`);
    } catch (error) {
      console.warn(`⚠️  Airdrop failed: ${error}. You may need to manually fund your wallet.`);
    }
  } else {
    console.log(`✅ Sufficient SOL balance: ${balanceInfo.balance / LAMPORTS_PER_SOL} SOL`);
  }
}

/**
 * Get or create an associated token account
 */
export async function getOrCreateAssociatedTokenAccount(
  connection: Connection,
  payer: Keypair,
  mint: PublicKey,
  owner: PublicKey
): Promise<PublicKey> {
  const associatedTokenAddress = await getAssociatedTokenAddress(
    mint,
    owner,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID
  );

  try {
    // Try to fetch the account
    await getAccount(connection, associatedTokenAddress, 'confirmed', TOKEN_PROGRAM_ID);
    console.log(`✅ Token account already exists: ${associatedTokenAddress.toBase58()}`);
    return associatedTokenAddress;
  } catch (error) {
    // Account doesn't exist, create it
    if (error instanceof TokenAccountNotFoundError || error instanceof TokenInvalidAccountOwnerError) {
      console.log(`📝 Creating associated token account: ${associatedTokenAddress.toBase58()}`);

      const transaction = new Transaction().add(
        createAssociatedTokenAccountInstruction(
          payer.publicKey,
          associatedTokenAddress,
          owner,
          mint,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID
        )
      );

      const signature = await sendAndConfirmTransaction(connection, transaction, [payer]);
      console.log(`✅ Token account created. Transaction: ${signature}`);
      return associatedTokenAddress;
    }
    throw error;
  }
}

/**
 * Get or create vault token account with proper PDA handling
 */
export async function getOrCreateVaultTokenAccount(
  connection: Connection,
  payer: Keypair,
  mint: PublicKey,
  vaultPDA: PublicKey
): Promise<PublicKey> {
  try {
    // First try the standard ATA approach
    const associatedTokenAddress = await getAssociatedTokenAddress(
      mint,
      vaultPDA,
      true, // Allow PDA owner
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    try {
      await getAccount(connection, associatedTokenAddress, 'confirmed', TOKEN_PROGRAM_ID);
      console.log(`✅ Vault token account already exists: ${associatedTokenAddress.toBase58()}`);
      return associatedTokenAddress;
    } catch (error) {
      if (error instanceof TokenAccountNotFoundError || error instanceof TokenInvalidAccountOwnerError) {
        console.log(`📝 Creating vault associated token account: ${associatedTokenAddress.toBase58()}`);

        const transaction = new Transaction().add(
          createAssociatedTokenAccountInstruction(
            payer.publicKey,
            associatedTokenAddress,
            vaultPDA, // Owner is the vault PDA
            mint,
            TOKEN_PROGRAM_ID,
            ASSOCIATED_TOKEN_PROGRAM_ID
          )
        );

        const signature = await sendAndConfirmTransaction(connection, transaction, [payer]);
        console.log(`✅ Vault token account created. Transaction: ${signature}`);
        return associatedTokenAddress;
      }
      throw error;
    }
  } catch (tokenOwnerError: any) {
    console.error(`❌ Cannot create vault token account: ${tokenOwnerError?.message || tokenOwnerError}`);
    console.log(`💡 This error usually means the vault PDA cannot own an associated token account.`);
    console.log(`💡 The original program might have a different approach for vault token accounts.`);

    // For now, we'll throw the error and let the user know they need to investigate
    // the program's specific implementation
    throw new Error(
      `Vault PDA cannot own an associated token account. ` +
      `Please check the program documentation for the correct approach to vault token accounts.`
    );
  }
}

/**
 * Get token account balance
 */
export async function getTokenBalance(
  connection: Connection,
  tokenAccount: PublicKey
): Promise<bigint> {
  try {
    const accountInfo = await getAccount(connection, tokenAccount, 'confirmed', TOKEN_PROGRAM_ID);
    return accountInfo.amount;
  } catch (error) {
    if (error instanceof TokenAccountNotFoundError) {
      return BigInt(0);
    }
    throw error;
  }
}

/**
 * Format token amount for display (assuming 6 decimals)
 */
export function formatTokenAmount(amount: bigint, decimals: number = 6): string {
  const divisor = BigInt(10 ** decimals);
  const whole = amount / divisor;
  const fraction = amount % divisor;
  return `${whole}.${fraction.toString().padStart(decimals, '0')}`;
}

/**
 * Create the deposit instruction data
 */
export function createDepositInstructionData(amount: number): Buffer {
  const buffer = Buffer.alloc(9); // 1 byte discriminator + 8 bytes amount
  buffer.writeUInt8(0, 0); // Discriminator for deposit instruction
  buffer.writeBigUInt64LE(BigInt(amount), 1); // Amount as little-endian u64
  return buffer;
}

/**
 * Log transaction details with explorer link
 */
export function logTransactionDetails(signature: string, network: string = 'devnet'): void {
  console.log(`\n🎉 Transaction successful!`);
  console.log(`📝 Signature: ${signature}`);
  console.log(`🔗 Explorer: https://explorer.solana.com/tx/${signature}?cluster=${network}`);
}

/**
 * Log account details for debugging
 */
export function logAccountDetails(
  userWallet: PublicKey,
  vaultPDA: PublicKey,
  userTokenAccount: PublicKey,
  vaultTokenAccount: PublicKey,
  mint: PublicKey
): void {
  console.log(`\n📋 Account Details:`);
  console.log(`👤 User Wallet: ${userWallet.toBase58()}`);
  console.log(`🏦 Vault PDA: ${vaultPDA.toBase58()}`);
  console.log(`💰 User Token Account: ${userTokenAccount.toBase58()}`);
  console.log(`🏛️  Vault Token Account: ${vaultTokenAccount.toBase58()}`);
  console.log(`🪙 Token Mint: ${mint.toBase58()}`);
}

/**
 * Validate that required accounts exist and have correct properties
 */
export async function validateAccounts(
  connection: Connection,
  userTokenAccount: PublicKey,
  vaultTokenAccount: PublicKey,
  vaultPDA: PublicKey,
  mint: PublicKey
): Promise<void> {
  try {
    // Check user token account
    const userAccount = await getAccount(connection, userTokenAccount, 'confirmed', TOKEN_PROGRAM_ID);
    if (userAccount.mint.toBase58() !== mint.toBase58()) {
      throw new Error('User token account mint mismatch');
    }

    // Check vault token account
    const vaultAccount = await getAccount(connection, vaultTokenAccount, 'confirmed', TOKEN_PROGRAM_ID);
    if (vaultAccount.mint.toBase58() !== mint.toBase58()) {
      throw new Error('Vault token account mint mismatch');
    }
    if (vaultAccount.owner.toBase58() !== vaultPDA.toBase58()) {
      throw new Error('Vault token account owner must be the vault PDA');
    }

    console.log(`✅ All accounts validated successfully`);
  } catch (error) {
    throw new Error(`Account validation failed: ${error}`);
  }
}