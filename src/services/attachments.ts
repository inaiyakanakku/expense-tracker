import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { getDb } from '../db/client';

function getReceiptsDirectory(): Directory {
  return new Directory(Paths.document, 'receipts');
}

function ensureReceiptsDirectory(): Directory {
  const dir = getReceiptsDirectory();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export interface StoredAttachmentResult {
  id: string;
  localUri: string;
  mimeType: string;
  sizeBytes: number;
}

export async function compressAndStageReceipt(sourceUri: string): Promise<{
  id: string;
  localUri: string;
  mimeType: string;
  sizeBytes: number;
}> {
  const receiptsDir = ensureReceiptsDirectory();
  const context = ImageManipulator.manipulate(sourceUri);
  const rendered = await context.resize({ width: 1200 }).renderAsync();
  const saved = await rendered.saveAsync({
    compress: 0.65,
    format: SaveFormat.JPEG,
  });

  const attachmentId = Crypto.randomUUID();
  const sourceFile = new File(saved.uri);
  const destFile = new File(receiptsDir, `${attachmentId}.jpg`);

  await sourceFile.move(destFile);

  return {
    id: attachmentId,
    localUri: destFile.uri,
    mimeType: 'image/jpeg',
    sizeBytes: destFile.size ?? 0,
  };
}

export async function saveCompressedReceipt(
  sourceUri: string,
  expenseId: string | null,
  assetId: string | null
): Promise<StoredAttachmentResult> {
  const staged = await compressAndStageReceipt(sourceUri);
  const nowIso = new Date().toISOString();

  const db = await getDb();
  try {
    await db.runAsync(
      `INSERT INTO expense_attachments (id, expense_id, asset_id, local_uri, mime_type, created_at)
       VALUES (?, ?, ?, ?, 'image/jpeg', ?)`,
      [staged.id, expenseId, assetId, staged.localUri, nowIso]
    );
  } catch (err) {
    deleteLocalReceiptFile(staged.localUri);
    throw err;
  }

  return staged;
}

export function deleteLocalReceiptFile(localUri: string): void {
  try {
    const receiptsDirUri = getReceiptsDirectory().uri;
    if (!localUri || !localUri.startsWith(receiptsDirUri)) return;
    const file = new File(localUri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore file cleanup errors on already-removed receipts.
  }
}

export async function deleteAttachmentById(attachmentId: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ local_uri: string }>(
    `SELECT local_uri FROM expense_attachments WHERE id = ?`,
    [attachmentId]
  );

  await db.runAsync(`DELETE FROM expense_attachments WHERE id = ?`, [attachmentId]);

  if (row?.local_uri) {
    deleteLocalReceiptFile(row.local_uri);
  }
}

function getAvatarsDirectory(): Directory {
  return new Directory(Paths.document, 'avatars');
}

function ensureAvatarsDirectory(): Directory {
  const dir = getAvatarsDirectory();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export async function saveCompressedAvatar(sourceUri: string): Promise<string> {
  if (Platform.OS === 'web') {
    try {
      const context = ImageManipulator.manipulate(sourceUri);
      const rendered = await context.resize({ width: 320 }).renderAsync();
      const saved = await rendered.saveAsync({
        compress: 0.7,
        format: SaveFormat.JPEG,
        base64: true,
      });
      if (saved.base64) {
        return `data:image/jpeg;base64,${saved.base64}`;
      }
      return saved.uri || sourceUri;
    } catch {
      return sourceUri;
    }
  }

  const avatarsDir = ensureAvatarsDirectory();
  const context = ImageManipulator.manipulate(sourceUri);
  const rendered = await context.resize({ width: 400 }).renderAsync();
  const saved = await rendered.saveAsync({
    compress: 0.7,
    format: SaveFormat.JPEG,
  });

  const avatarId = Crypto.randomUUID();
  const sourceFile = new File(saved.uri);
  const destFile = new File(avatarsDir, `${avatarId}.jpg`);
  await sourceFile.move(destFile);
  return destFile.uri;
}

export function deleteLocalAvatarFile(localUri: string | null | undefined): void {
  if (Platform.OS === 'web') return;
  try {
    const avatarsDirUri = getAvatarsDirectory().uri;
    if (!localUri || !localUri.startsWith(avatarsDirUri)) return;
    const file = new File(localUri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore cleanup errors for missing avatar files.
  }
}
