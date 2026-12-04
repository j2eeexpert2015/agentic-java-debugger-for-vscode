// The build stamp of this extension: the git commit it was built from, with "+ changes" when files differed from it
// (Eclipse OPEN-95, the same stamp the MCP server jar carries). scripts/copy-assets.mjs copies the report module's
// build-stamp.properties into media/, since both are built together from one checkout. Pure Node.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const UNKNOWN = 'unknown';

/** "commit=3f2c1a9" and "changes=true" to "3f2c1a9 + changes"; anything else "unknown". Pure. */
export function parseStamp(properties: string): string {
  const value = (key: string) => new RegExp(`^\\s*${key}\\s*[=:]\\s*(\\S*)\\s*$`, 'm').exec(properties)?.[1] ?? '';
  const commit = value('commit');
  if (!/^[0-9a-f]{7,40}$/.test(commit)) return UNKNOWN;
  return commit + (value('changes') === 'true' ? ' + changes' : '');
}

/** This extension's stamp, read once from media/build-stamp.properties. */
export function extensionStamp(extensionPath: string): string {
  try {
    return parseStamp(readFileSync(join(extensionPath, 'media', 'build-stamp.properties'), 'utf8'));
  } catch {
    return UNKNOWN;
  }
}
