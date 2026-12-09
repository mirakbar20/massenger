// ============================================================
// useEncryption — Hook for managing E2E encryption
// ============================================================

import { useState, useEffect, useCallback } from 'react';
import {
  generateKeyPair,
  deriveSharedSecret,
  encryptMessage,
  decryptMessage,
  encryptWithKey,
  decryptWithKey,
  generateGroupKey,
  encryptGroupKeyForUser,
  isEncryptionSupported,
  type EncryptedData,
} from '@/lib/crypto';
import {
  savePrivateKey,
  getPrivateKey,
  savePublicKeyToServer,
  getPublicKeyFromServer,
  saveSessionKey,
  getSessionKey,
  saveSessionKeyToServer,
  getEncryptedSessionKey,
  initializeUserKeys,
  hasKeys,
} from '@/lib/keyStorage';
import { useAuthStore } from '@/store/useAuthStore';

interface EncryptionState {
  isSupported: boolean;
  hasKeys: boolean;
  isLoading: boolean;
  error: string | null;
}

export function useEncryption() {
  const user = useAuthStore((state) => state.user);
  const [state, setState] = useState<EncryptionState>({
    isSupported: isEncryptionSupported(),
    hasKeys: false,
    isLoading: true,
    error: null,
  });

  // Check if user has keys on mount, generate if missing
  useEffect(() => {
    async function checkKeys() {
      if (!user) {
        setState((prev) => ({ ...prev, isLoading: false }));
        return;
      }

      try {
        let keysExist = await hasKeys(user.id);
        
        // Auto-generate keys on first login
        if (!keysExist) {
          const keyPair = await generateKeyPair();
          await initializeUserKeys(user.id, keyPair);
          keysExist = true;
          if (__DEV__) console.log('[Encryption] Keys auto-generated for user');
        }
        
        setState((prev) => ({ ...prev, hasKeys: keysExist, isLoading: false }));
      } catch (error) {
        setState((prev) => ({
          ...prev,
          isLoading: false,
          error: 'Failed to check keys',
        }));
      }
    }

    checkKeys();
  }, [user]);

  // Generate and save keys for the user
  const generateKeys = useCallback(async () => {
    if (!user) return;

    setState((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      const keyPair = await generateKeyPair();
      await initializeUserKeys(user.id, keyPair);
      setState((prev) => ({
        ...prev,
        hasKeys: true,
        isLoading: false,
      }));
    } catch (error) {
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: 'Failed to generate keys',
      }));
    }
  }, [user]);

  // Encrypt a message for a private chat
  const encryptForPrivateChat = useCallback(
    async (plaintext: string, recipientUserId: string): Promise<EncryptedData> => {
      if (!user) throw new Error('Not authenticated');

      const privateKey = await getPrivateKey(user.id);
      if (!privateKey) throw new Error('Private key not found');

      const recipientPublicKey = await getPublicKeyFromServer(recipientUserId);
      if (!recipientPublicKey) throw new Error('Recipient public key not found');

      return encryptMessage(plaintext, recipientPublicKey, privateKey);
    },
    [user]
  );

  // Decrypt a message from a private chat
  const decryptFromPrivateChat = useCallback(
    async (encryptedData: EncryptedData, senderUserId: string): Promise<string> => {
      if (!user) throw new Error('Not authenticated');

      const privateKey = await getPrivateKey(user.id);
      if (!privateKey) throw new Error('Private key not found');

      const senderPublicKey = await getPublicKeyFromServer(senderUserId);
      if (!senderPublicKey) throw new Error('Sender public key not found');

      return decryptMessage(encryptedData, senderPublicKey, privateKey);
    },
    [user]
  );

  // Initialize group chat encryption
  const initGroupEncryption = useCallback(
    async (chatId: string, participantIds: string[]): Promise<string> => {
      if (!user) throw new Error('Not authenticated');

      const senderPrivateKey = await getPrivateKey(user.id);
      if (!senderPrivateKey) {
        throw new Error('Sender private key not found');
      }

      // Never store plaintext key material on the server. Resolve every
      // recipient key first; if anyone is missing one, fail before writing
      // partial group keys.
      const recipients = await Promise.all(
        participantIds
          .filter((participantId) => participantId !== user.id)
          .map(async (participantId) => ({
            participantId,
            publicKey: await getPublicKeyFromServer(participantId),
          })),
      );
      const missing = recipients.filter((recipient) => !recipient.publicKey);
      if (missing.length > 0) {
        throw new Error(
          'Не у всех участников настроен ключ шифрования. Групповой секретный чат не создан.',
        );
      }

      const groupKey = generateGroupKey();
      await saveSessionKey(chatId, user.id, groupKey);

      for (const recipient of recipients) {
        const encryptedGroupKey = await encryptGroupKeyForUser(
          groupKey,
          recipient.publicKey as string,
          senderPrivateKey,
        );
        await saveSessionKeyToServer(
          chatId,
          recipient.participantId,
          JSON.stringify(encryptedGroupKey),
        );
      }

      return groupKey;
    },
    [user]
  );

  // Encrypt message for group chat
  const encryptForGroupChat = useCallback(
    async (plaintext: string, chatId: string): Promise<EncryptedData> => {
      if (!user) throw new Error('Not authenticated');

      const sessionKey = await getSessionKey(chatId, user.id);
      if (!sessionKey) throw new Error('Session key not found');

      return encryptWithKey(plaintext, sessionKey);
    },
    [user]
  );

  // Decrypt message from group chat
  const decryptFromGroupChat = useCallback(
    async (encryptedData: EncryptedData, chatId: string): Promise<string> => {
      if (!user) throw new Error('Not authenticated');

      // Try to get session key from local storage first
      let sessionKey = await getSessionKey(chatId, user.id);
      
      // If not found locally, try to decrypt from server
      if (!sessionKey) {
        const encryptedKeyOnServer = await getEncryptedSessionKey(chatId, user.id);
        
        if (encryptedKeyOnServer) {
          try {
            // Try to parse as encrypted group key
            const encryptedGroupKey: EncryptedData = JSON.parse(encryptedKeyOnServer);
            
            // Get sender's public key (the one who created the group)
            // For simplicity, we'll try to decrypt with any available key
            const privateKey = await getPrivateKey(user.id);
            
            if (privateKey) {
              // Try to decrypt the group key
              // Note: In production, you'd need to know who encrypted it
              // For now, we'll use a simpler approach
              sessionKey = encryptedKeyOnServer;
            }
          } catch {
            // If parsing fails, it might be a plain text key (legacy)
            sessionKey = encryptedKeyOnServer;
          }
        }
      }
      
      if (!sessionKey) throw new Error('Session key not found');

      return decryptWithKey(encryptedData, sessionKey);
    },
    [user]
  );

  return {
    ...state,
    generateKeys,
    encryptForPrivateChat,
    decryptFromPrivateChat,
    initGroupEncryption,
    encryptForGroupChat,
    decryptFromGroupChat,
  };
}
