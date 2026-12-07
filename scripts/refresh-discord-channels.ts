import { mkdirSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  MANIFEST_URL,
  discordCache,
  publicManifestChannels,
} from '../src/lib/discord-manifest';

export async function refreshDiscordChannels({
  fetchImpl = fetch,
  file = discordCache,
  logger = console,
}: {
  fetchImpl?: typeof fetch;
  file?: string;
  logger?: Pick<Console, 'log' | 'warn'>;
} = {}) {
  try {
    const response = await fetchImpl(MANIFEST_URL, {
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest: unknown = await response.json();
    const channels = publicManifestChannels(manifest);
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    writeFileSync(
      temporary,
      JSON.stringify({
        source: MANIFEST_URL,
        fetchedAt: new Date().toISOString(),
        manifest,
      }),
    );
    renameSync(temporary, file);
    logger.log(
      `Refreshed live Discord manifest: ${channels.length} public channels, ${channels.filter((c) => c.path).length} mapped destinations.`,
    );
  } catch (error) {
    // Existing build cache is usable only if it still validates and passes today's allowlist.
    const cached = JSON.parse(readFileSync(file, 'utf8'));
    if (cached.source !== MANIFEST_URL) throw error;
    publicManifestChannels(cached.manifest);
    logger.warn(
      `Discord manifest refresh failed; using last valid cache from ${cached.fetchedAt}.`,
      error,
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await refreshDiscordChannels();
