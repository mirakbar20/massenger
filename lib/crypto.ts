// ============================================================
// Crypto Library — ECDH (P-256) + AES-256-GCM
// ============================================================

import * as Crypto from 'expo-crypto';

// Types
export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export interface EncryptedData {
  ciphertext: string;
  iv: string;
  salt: string;
}

// Generate a random hex string
function randomHex(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Convert string to ArrayBuffer
function stringToArrayBuffer(str: string): ArrayBuffer {
  const encoder = new TextEncoder();
  return encoder.encode(str).buffer;
}

// Convert ArrayBuffer to hex string
function arrayBufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Convert hex string to ArrayBuffer
function hexToArrayBuffer(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes.buffer;
}

// Import a JWK private key
async function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );
}

// Import a JWK public key
async function importPublicKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    []
  );
}

// Export a CryptoKey to JWK
async function exportKey(key: CryptoKey): Promise<JsonWebKey> {
  return crypto.subtle.exportKey('jwk', key);
}

// Derive a key from password using PBKDF2
async function deriveKey(
  password: string,
  salt: string
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: hexToArrayBuffer(salt),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

// Generate ECDH (P-256) key pair
export async function generateKeyPair(): Promise<KeyPair> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits']
  );

  const privateKeyJwk = await exportKey(keyPair.privateKey);
  const publicKeyJwk = await exportKey(keyPair.publicKey);

  return {
    publicKey: JSON.stringify(publicKeyJwk),
    privateKey: JSON.stringify(privateKeyJwk),
  };
}

// Derive shared secret using ECDH
async function deriveEcdhSharedSecret(
  privateKeyJwk: JsonWebKey,
  publicKeyJwk: JsonWebKey
): Promise<ArrayBuffer> {
  const privateKey = await importPrivateKey(privateKeyJwk);
  const publicKey = await importPublicKey(publicKeyJwk);

  // Derive bits using ECDH
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: publicKey },
    privateKey,
    256
  );

  return sharedBits;
}

// Derive shared secret from private key and recipient's public key
export async function deriveSharedSecret(
  privateKey: string,
  publicKey: string
): Promise<string> {
  let privateKeyJwk: JsonWebKey;
  let publicKeyJwk: JsonWebKey;
  try {
    privateKeyJwk = JSON.parse(privateKey);
    publicKeyJwk = JSON.parse(publicKey);
  } catch {
    // Legacy keys were stored as plain strings, not JWK. Keep read
    // compatibility for those only; malformed JWK must fail closed.
    return Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      privateKey + publicKey
    );
  }

  try {
    const sharedBits = await deriveEcdhSharedSecret(privateKeyJwk, publicKeyJwk);
    return arrayBufferToHex(sharedBits);
  } catch {
    throw new Error('Invalid E2EE key material');
  }
}

// Encrypt a message using AES-256-GCM
export async function encryptMessage(
  plaintext: string,
  recipientPublicKey: string,
  senderPrivateKey: string
): Promise<EncryptedData> {
  // Derive shared secret
  const sharedSecret = await deriveSharedSecret(
    senderPrivateKey,
    recipientPublicKey
  );

  // Generate random salt and IV
  const salt = randomHex(16);
  const iv = randomHex(12);

  // Derive encryption key from shared secret
  const key = await deriveKey(sharedSecret, salt);

  // Encrypt
  const encoder = new TextEncoder();
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: hexToArrayBuffer(iv) },
    key,
    encoder.encode(plaintext)
  );

  return {
    ciphertext: arrayBufferToHex(encrypted),
    iv,
    salt,
  };
}

// Decrypt a message using AES-256-GCM
export async function decryptMessage(
  encryptedData: EncryptedData,
  senderPublicKey: string,
  recipientPrivateKey: string
): Promise<string> {
  // Derive shared secret
  const sharedSecret = await deriveSharedSecret(
    recipientPrivateKey,
    senderPublicKey
  );

  // Derive decryption key
  const key = await deriveKey(sharedSecret, encryptedData.salt);

  // Decrypt
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: hexToArrayBuffer(encryptedData.iv) },
    key,
    hexToArrayBuffer(encryptedData.ciphertext)
  );

  const decoder = new TextDecoder();
  return decoder.decode(decrypted);
}

// Encrypt with a pre-shared key (for group chats)
export async function encryptWithKey(
  plaintext: string,
  sharedKey: string
): Promise<EncryptedData> {
  const salt = randomHex(16);
  const iv = randomHex(12);

  const key = await deriveKey(sharedKey, salt);

  const encoder = new TextEncoder();
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: hexToArrayBuffer(iv) },
    key,
    encoder.encode(plaintext)
  );

  return {
    ciphertext: arrayBufferToHex(encrypted),
    iv,
    salt,
  };
}

// Decrypt with a pre-shared key (for group chats)
export async function decryptWithKey(
  encryptedData: EncryptedData,
  sharedKey: string
): Promise<string> {
  const key = await deriveKey(sharedKey, encryptedData.salt);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: hexToArrayBuffer(encryptedData.iv) },
    key,
    hexToArrayBuffer(encryptedData.ciphertext)
  );

  const decoder = new TextDecoder();
  return decoder.decode(decrypted);
}

// Generate a random key for group chats
export function generateGroupKey(): string {
  return randomHex(32);
}

// Encrypt group key with recipient's public key
export async function encryptGroupKeyForUser(
  groupKey: string,
  recipientPublicKey: string,
  senderPrivateKey: string
): Promise<EncryptedData> {
  return encryptMessage(groupKey, recipientPublicKey, senderPrivateKey);
}

// Decrypt group key with recipient's private key
export async function decryptGroupKeyForUser(
  encryptedGroupKey: EncryptedData,
  senderPublicKey: string,
  recipientPrivateKey: string
): Promise<string> {
  return decryptMessage(encryptedGroupKey, senderPublicKey, recipientPrivateKey);
}

// Helper: Check if encryption is available
export function isEncryptionSupported(): boolean {
  return typeof crypto !== 'undefined' && crypto.subtle !== undefined;
}
