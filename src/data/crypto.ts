export const DATABASE_NAME = 'tabvo-vault';
export const SCHEMA_VERSION = 1;
export const AES_TAG_LENGTH = 128;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export interface EncryptedRecord {
  key: string;
  namespace: string;
  id: string;
  space: string;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: ArrayBuffer;
}

export function additionalData(
  databaseName: string,
  space: string,
  id: string,
): Uint8Array<ArrayBuffer> {
  return encoder.encode(`${databaseName}:${SCHEMA_VERSION}:${space}:${id}`);
}

export function generateDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptRecord(
  key: CryptoKey,
  databaseName: string,
  namespace: string,
  id: string,
  space: string,
  value: unknown,
): Promise<EncryptedRecord> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: additionalData(databaseName, space, id),
      tagLength: AES_TAG_LENGTH,
    },
    key,
    encoder.encode(JSON.stringify({ namespace, id, value })),
  );
  return { key: `${namespace}:${id}`, namespace, id, space, iv, ciphertext };
}

export async function decryptRecord(
  key: CryptoKey,
  databaseName: string,
  record: EncryptedRecord,
): Promise<unknown> {
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: record.iv,
      additionalData: additionalData(databaseName, record.space, record.id),
      tagLength: AES_TAG_LENGTH,
    },
    key,
    record.ciphertext,
  );
  const payload: unknown = JSON.parse(decoder.decode(plaintext));
  if (!payload || typeof payload !== 'object') throw new Error('Invalid encrypted Tabvo record.');
  const data = payload as { namespace?: string; id?: string; value?: unknown };
  if (
    data.namespace !== record.namespace ||
    data.id !== record.id ||
    record.key !== `${record.namespace}:${record.id}`
  ) {
    throw new Error('Encrypted Tabvo record metadata does not match.');
  }
  return data.value;
}
