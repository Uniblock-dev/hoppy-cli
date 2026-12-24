import { arrayOf, bossId, hasShape, oneOf, stringValue, whole } from './boss-shape.ts';

type BossFileHoppy = { name: string; id: string };
type BossFileEntry = { name: string; type: 'folder' | 'file'; size?: number; modified?: string };

type BossFilesCard = { kind: 'files'; hoppy: BossFileHoppy; path: string; entries: BossFileEntry[]; more?: true };
export type BossFileCard = { kind: 'file'; hoppy: BossFileHoppy; path: string; size: number; text?: string; truncated?: true };
type BossDownloadCard = { kind: 'download'; hoppy: BossFileHoppy; path: string; name: string; size?: number };
type BossUploadCard = { kind: 'upload'; hoppy: BossFileHoppy };
export const BOSS_UPLOAD_BYTES = 64 * 1024;
export type BossFileDisplayCard = BossFilesCard | BossFileCard | BossDownloadCard | BossUploadCard;

const fileHoppy = (value: unknown) => hasShape(value, { name: stringValue, id: bossId });
const fileEntry = (value: unknown) => hasShape(value, { name: stringValue, type: oneOf('folder', 'file') }, { size: whole, modified: stringValue });

export function isBossFilesCard(value: unknown): value is BossFilesCard {
  return hasShape(value, { kind: oneOf('files'), hoppy: fileHoppy, path: stringValue,
    entries: entries => Array.isArray(entries) && entries.length <= 200 && arrayOf(fileEntry)(entries) }, { more: flag => flag === true });
}

export function isBossFileCard(value: unknown): value is BossFileCard {
  return hasShape(value, { kind: oneOf('file'), hoppy: fileHoppy, path: stringValue, size: whole },
    { text: stringValue, truncated: flag => flag === true });
}

export function isBossDownloadCard(value: unknown): value is BossDownloadCard {
  return hasShape(value, { kind: oneOf('download'), hoppy: fileHoppy, path: stringValue, name: stringValue }, { size: whole });
}

export function isBossUploadCard(value: unknown): value is BossUploadCard {
  return hasShape(value, { kind: oneOf('upload'), hoppy: fileHoppy });
}
