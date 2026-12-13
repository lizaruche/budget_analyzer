import { sha256Hex } from './fileSha256';

export interface BackupEnvelope {
  containerVersion: '1.0.0';
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  payload: string;
}

export interface BackupPayload {
  schemaVersion: '1.0.0';
  createdAt: string;
  checksums: Record<string, string>;
  tables: Record<string, unknown[]>;
}

const ITERATIONS = 210_000;

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]!);
  return btoa(binary);
}

function bytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function key(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(salt), iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(payload: BackupPayload, passphrase: string): Promise<BackupEnvelope> {
  if (!passphrase) throw new Error('BACKUP_PASSPHRASE_REQUIRED');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encryptionKey = await key(passphrase, salt, ITERATIONS);
  const plaintext = new TextEncoder().encode(stableStringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encryptionKey, plaintext);
  return {
    containerVersion: '1.0.0',
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: base64(salt) },
    cipher: { name: 'AES-GCM', iv: base64(iv) },
    payload: base64(new Uint8Array(encrypted)),
  };
}

export async function checksumTables(tables: Record<string, unknown[]>): Promise<Record<string, string>> {
  const checksums: Record<string, string> = {};
  for (const name of Object.keys(tables).sort()) {
    const records = [...(tables[name] ?? [])].sort((left, right) => stableStringify(left).localeCompare(stableStringify(right)));
    checksums[name] = await sha256Hex(new TextEncoder().encode(stableStringify(records)));
  }
  return checksums;
}

export async function verifyBackupPayload(payload: BackupPayload): Promise<void> {
  if (payload.schemaVersion !== '1.0.0') throw new Error('BACKUP_SCHEMA_UNSUPPORTED');
  const expected = await checksumTables(payload.tables);
  for (const [table, checksum] of Object.entries(expected)) {
    if (payload.checksums[table] !== checksum) throw new Error('BACKUP_CHECKSUM_MISMATCH');
  }
}

export async function decryptBackup(envelope: BackupEnvelope, passphrase: string): Promise<BackupPayload> {
  if (!passphrase) throw new Error('BACKUP_PASSPHRASE_REQUIRED');
  if (envelope.containerVersion !== '1.0.0') throw new Error('BACKUP_SCHEMA_UNSUPPORTED');
  try {
    const decryptionKey = await key(passphrase, bytes(envelope.kdf.salt), envelope.kdf.iterations);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes(envelope.cipher.iv) as Uint8Array<ArrayBuffer> },
      decryptionKey,
      bytes(envelope.payload) as Uint8Array<ArrayBuffer>,
    );
    const payload = JSON.parse(new TextDecoder().decode(decrypted)) as BackupPayload;
    await verifyBackupPayload(payload);
    return payload;
  } catch (error) {
    if (error instanceof Error && ['BACKUP_SCHEMA_UNSUPPORTED', 'BACKUP_CHECKSUM_MISMATCH'].includes(error.message)) throw error;
    throw new Error('BACKUP_AUTH_FAILED');
  }
}
