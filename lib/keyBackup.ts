// ============================================================
// Key Backup — E2EE private key backup/restore across devices
//
// The private key (the exact JWK text stored by keyStorage) is encrypted on
// this device with AES-256-GCM using a key derived from a user passphrase via
// PBKDF2-SHA256. Only ciphertext, salt and IV are sent to Supabase.
//
// Security invariants:
// - the passphrase is never persisted, transmitted or logged;
// - a fresh random salt and IV are generated for every backup;
// - restoring never replaces an existing local key or a different server
//   public key unless the caller explicitly confirms it.
// ============================================================

import { getPrivateKey, savePrivateKey } from './keyStorage';
import { supabase } from './supabase';

export const KEY_BACKUP_TABLE = 'key_backups';
export const KEY_BACKUP_VERSION = 1;
export const KEY_BACKUP_KDF_ITERATIONS = 600_000;
export const MIN_KEY_BACKUP_PASSPHRASE_LENGTH = 12;
export const MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH = 8;

const MIN_READABLE_KDF_ITERATIONS = 200_000;
const MAX_KEY_BACKUP_KDF_ITERATIONS = 2_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const SALT_HEX_LENGTH = SALT_BYTES * 2;
const IV_HEX_LENGTH = IV_BYTES * 2;

export type KeyBackupErrorCode =
  | 'INVALID_PASSPHRASE'
  | 'NO_LOCAL_KEY'
  | 'NOT_FOUND'
  | 'LOCAL_KEY_EXISTS'
  | 'SERVER_KEY_CHANGED'
  | 'WRONG_PASSPHRASE'
  | 'INVALID_BACKUP'
  | 'UNSUPPORTED_VERSION'
  | 'UNSUPPORTED'
  | 'CRYPTO_ERROR'
  | 'BACKUP_UNAVAILABLE'
  | 'FORBIDDEN'
  | 'STORAGE_ERROR';

export class KeyBackupError extends Error {
  readonly code: KeyBackupErrorCode;

  constructor(code: KeyBackupErrorCode, message: string) {
    super(message);
    this.name = 'KeyBackupError';
    this.code = code;
  }
}

export interface KeyBackupInfo {
  createdAt: string;
  updatedAt: string;
  kdfIterations: number;
  version: number;
}

export type PublicKeyStatus = 'unchanged' | 'updated' | 'legacy' | 'sync_failed';

export interface RestoreKeyBackupResult {
  info: KeyBackupInfo;
  publicKeyStatus: PublicKeyStatus;
}

interface BackupRow {
  encrypted_private_key?: unknown;
  salt?: unknown;
  iv?: unknown;
  kdf_iterations?: unknown;
  version?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
}

function isWebCryptoAvailable(): boolean {
  return typeof crypto !== 'undefined' && crypto != null && crypto.subtle != null;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function isHex(value: string, expectedLength: number | null): boolean {
  if (expectedLength !== null && value.length !== expectedLength) return false;
  return value.length > 0 && value.length % 2 === 0 && /^[0-9a-f]+$/i.test(value);
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function assertUserId(userId: string): void {
  if (typeof userId !== 'string' || userId.length === 0) {
    throw new KeyBackupError('FORBIDDEN', 'A signed-in user is required');
  }
}

function assertPassphrase(passphrase: string): void {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_KEY_BACKUP_PASSPHRASE_LENGTH) {
    throw new KeyBackupError(
      'INVALID_PASSPHRASE',
      `The backup passphrase must be at least ${MIN_KEY_BACKUP_PASSPHRASE_LENGTH} characters`,
    );
  }
  if (/^(.)\1+$/.test(passphrase) || /^(?:password|passphrase|qwerty|123456)/i.test(passphrase)) {
    throw new KeyBackupError('INVALID_PASSPHRASE', 'The backup passphrase is too predictable');
  }
}

function assertRestorePassphrase(passphrase: string): void {
  // Older backups may have been created with the previous 8-character policy.
  if (typeof passphrase !== 'string' || passphrase.length < MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH) {
    throw new KeyBackupError(
      'INVALID_PASSPHRASE',
      `The backup passphrase must be at least ${MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH} characters`,
    );
  }
}

async function deriveBackupKey(
  passphrase: string,
  saltHex: string,
  iterations: number,
): Promise<CryptoKey> {
  if (!isWebCryptoAvailable()) {
    throw new KeyBackupError('UNSUPPORTED', 'WebCrypto is not available on this device');
  }
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_READABLE_KDF_ITERATIONS ||
    iterations > MAX_KEY_BACKUP_KDF_ITERATIONS
  ) {
    throw new KeyBackupError('INVALID_BACKUP', 'Unsupported KDF iteration count');
  }

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// Encrypt the exact stored private-key text and verify the round-trip before
// anything is uploaded. The derived CryptoKey is reused for the check, so this
// costs one extra AES operation, not another PBKDF2 run.
async function encryptPrivateKey(
  privateKey: string,
  passphrase: string,
  salt: string,
  iv: string,
  iterations: number,
): Promise<string> {
  const key = await deriveBackupKey(passphrase, salt, iterations);
  const ivBytes = hexToBytes(iv);
  const plaintext = new TextEncoder().encode(privateKey);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, key, plaintext);
  const roundTrip = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, key, encrypted);

  if (new TextDecoder().decode(roundTrip) !== privateKey) {
    throw new KeyBackupError('CRYPTO_ERROR', 'Backup round-trip verification failed');
  }

  return bytesToHex(new Uint8Array(encrypted));
}

async function decryptPrivateKey(
  ciphertextHex: string,
  passphrase: string,
  salt: string,
  iv: string,
  iterations: number,
): Promise<string> {
  const key = await deriveBackupKey(passphrase, salt, iterations);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: hexToBytes(iv) },
    key,
    hexToBytes(ciphertextHex),
  );
  return new TextDecoder().decode(decrypted);
}

function toInfo(row: BackupRow): KeyBackupInfo {
  return {
    createdAt: typeof row.created_at === 'string' ? row.created_at : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : '',
    kdfIterations: Number(row.kdf_iterations) || KEY_BACKUP_KDF_ITERATIONS,
    version: Number(row.version) || KEY_BACKUP_VERSION,
  };
}

function mapDbError(error: unknown): KeyBackupError {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '42P01' || code === 'PGRST205') {
    return new KeyBackupError('BACKUP_UNAVAILABLE', 'Key backup storage is not available');
  }
  if (code === '42501') {
    return new KeyBackupError('FORBIDDEN', 'The current session cannot access the key backup');
  }
  return new KeyBackupError('STORAGE_ERROR', 'Key backup storage request failed');
}

// Build a public JWK from the private JWK so the server can keep advertising a
// public key that matches the restored private key. Returns null for legacy
// non-JWK keys, which must keep working unchanged.
function derivePublicKeyJwk(privateKey: string): string | null {
  try {
    const jwk = JSON.parse(privateKey) as Record<string, unknown> | null;
    if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256') return null;
    if (typeof jwk.x !== 'string' || typeof jwk.y !== 'string') return null;
    if (typeof jwk.d !== 'string') return null;
    return JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true });
  } catch {
    return null;
  }
}

function publicKeysMatch(serverKey: string | null, localKey: string): boolean {
  if (!serverKey) return false;
  if (serverKey === localKey) return true;
  try {
    const server = JSON.parse(serverKey) as Record<string, unknown>;
    const local = JSON.parse(localKey) as Record<string, unknown>;
    return (
      server.kty === local.kty &&
      server.crv === local.crv &&
      server.x === local.x &&
      server.y === local.y
    );
  } catch {
    return false;
  }
}

async function readServerPublicKey(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('public_key')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    throw new KeyBackupError('STORAGE_ERROR', 'Unable to verify the server public key');
  }
  return typeof data?.public_key === 'string' ? data.public_key : null;
}

async function publishPublicKey(userId: string, publicKey: string): Promise<boolean> {
  const { error } = await supabase
    .from('profiles')
    .update({ public_key: publicKey })
    .eq('id', userId);
  return !error;
}

export function formatKeyBackupDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export async function getKeyBackupInfo(userId: string): Promise<KeyBackupInfo | null> {
  assertUserId(userId);
  const { data, error } = await supabase
    .from(KEY_BACKUP_TABLE)
    .select('created_at, updated_at, kdf_iterations, version')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw mapDbError(error);
  return data ? toInfo(data as BackupRow) : null;
}

export async function createKeyBackup(
  userId: string,
  passphrase: string,
): Promise<KeyBackupInfo> {
  assertUserId(userId);
  assertPassphrase(passphrase);
  if (!isWebCryptoAvailable()) {
    throw new KeyBackupError('UNSUPPORTED', 'WebCrypto is not available on this device');
  }

  const privateKey = await getPrivateKey(userId);
  if (!privateKey) {
    throw new KeyBackupError('NO_LOCAL_KEY', 'There is no local private key to back up');
  }

  const salt = randomHex(SALT_BYTES);
  const iv = randomHex(IV_BYTES);

  let ciphertext: string;
  try {
    ciphertext = await encryptPrivateKey(
      privateKey,
      passphrase,
      salt,
      iv,
      KEY_BACKUP_KDF_ITERATIONS,
    );
  } catch (error) {
    if (error instanceof KeyBackupError) throw error;
    throw new KeyBackupError('CRYPTO_ERROR', 'Failed to encrypt the private key');
  }

  const { data, error } = await supabase
    .from(KEY_BACKUP_TABLE)
    .upsert(
      {
        user_id: userId,
        encrypted_private_key: ciphertext,
        salt,
        iv,
        kdf_iterations: KEY_BACKUP_KDF_ITERATIONS,
        version: KEY_BACKUP_VERSION,
      },
      { onConflict: 'user_id' },
    )
    .select('created_at, updated_at, kdf_iterations, version')
    .single();
  if (error) throw mapDbError(error);
  if (!data) throw new KeyBackupError('STORAGE_ERROR', 'The key backup was not stored');

  return toInfo(data as BackupRow);
}

export async function restoreKeyBackup(
  userId: string,
  passphrase: string,
  options: { overwrite?: boolean; allowServerKeyReplacement?: boolean } = {},
): Promise<RestoreKeyBackupResult> {
  assertUserId(userId);
  assertRestorePassphrase(passphrase);
  if (!isWebCryptoAvailable()) {
    throw new KeyBackupError('UNSUPPORTED', 'WebCrypto is not available on this device');
  }

  // Never replace an existing local key without explicit caller consent.
  const existingLocalKey = await getPrivateKey(userId);
  if (existingLocalKey && !options.overwrite) {
    throw new KeyBackupError('LOCAL_KEY_EXISTS', 'A local private key already exists');
  }

  const { data, error } = await supabase
    .from(KEY_BACKUP_TABLE)
    .select('encrypted_private_key, salt, iv, kdf_iterations, version, created_at, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw mapDbError(error);
  if (!data) throw new KeyBackupError('NOT_FOUND', 'No key backup exists for this account');

  const row = data as BackupRow;
  const version = Number(row.version);
  if (!Number.isInteger(version) || version < 1) {
    throw new KeyBackupError('INVALID_BACKUP', 'The key backup has an invalid version');
  }
  if (version > KEY_BACKUP_VERSION) {
    throw new KeyBackupError('UNSUPPORTED_VERSION', 'The key backup version is not supported');
  }

  const iterations = Number(row.kdf_iterations);
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_READABLE_KDF_ITERATIONS ||
    iterations > MAX_KEY_BACKUP_KDF_ITERATIONS
  ) {
    throw new KeyBackupError('INVALID_BACKUP', 'The key backup has an invalid KDF iteration count');
  }

  const salt = typeof row.salt === 'string' ? row.salt : '';
  const iv = typeof row.iv === 'string' ? row.iv : '';
  const ciphertext = typeof row.encrypted_private_key === 'string' ? row.encrypted_private_key : '';
  if (!isHex(salt, SALT_HEX_LENGTH) || !isHex(iv, IV_HEX_LENGTH) || !isHex(ciphertext, null)) {
    throw new KeyBackupError('INVALID_BACKUP', 'The key backup is malformed');
  }

  let privateKey: string;
  try {
    privateKey = await decryptPrivateKey(ciphertext, passphrase, salt, iv, iterations);
  } catch {
    // AES-GCM authentication failure is indistinguishable from a wrong
    // passphrase, so both are reported with the same safe message.
    throw new KeyBackupError('WRONG_PASSPHRASE', 'Unable to decrypt the key backup');
  }
  if (!privateKey) {
    throw new KeyBackupError('INVALID_BACKUP', 'The key backup is empty');
  }

  const publicKey = derivePublicKeyJwk(privateKey);
  let serverKey: string | null = null;
  if (publicKey) {
    serverKey = await readServerPublicKey(userId);
    if (
      serverKey &&
      !publicKeysMatch(serverKey, publicKey) &&
      !options.allowServerKeyReplacement
    ) {
      throw new KeyBackupError(
        'SERVER_KEY_CHANGED',
        'The server already publishes a different encryption key',
      );
    }
  }

  await savePrivateKey(userId, privateKey);

  let publicKeyStatus: PublicKeyStatus = 'unchanged';
  if (!publicKey) {
    publicKeyStatus = 'legacy';
  } else if (!serverKey || !publicKeysMatch(serverKey, publicKey)) {
    publicKeyStatus = (await publishPublicKey(userId, publicKey)) ? 'updated' : 'sync_failed';
  }

  return { info: toInfo(row), publicKeyStatus };
}

export async function deleteKeyBackup(userId: string): Promise<void> {
  assertUserId(userId);
  const { error } = await supabase.from(KEY_BACKUP_TABLE).delete().eq('user_id', userId);
  if (error) throw mapDbError(error);
}
