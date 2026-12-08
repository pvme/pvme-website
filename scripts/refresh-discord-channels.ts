import { mkdirSync, writeFileSync, readFileSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  MANIFEST_URL,
  discordCache,
  publicManifestChannels,
  verifiedAppliedSnapshot,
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
    const revision = response.headers.get('X-Manifest-Revision');
    const pending = response.headers.get('X-Manifest-Pending');
    if (
      !revision ||
      !/^[a-f0-9]{40}$/i.test(revision) ||
      !['true', 'false'].includes(pending || '')
    )
      throw new Error('Invalid applied manifest revision/pending headers');
    const manifest: unknown = await response.json();
    const snapshot = verifiedAppliedSnapshot({
      source: MANIFEST_URL,
      revision,
      pending: pending === 'true',
      fetchedAt: new Date().toISOString(),
      manifest,
    });
    const channels = publicManifestChannels(manifest);
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, JSON.stringify(snapshot));
    renameSync(temporary, file);
    logger.log(
      'Refreshed applied Discord manifest ' +
        revision +
        ': ' +
        channels.length +
        ' public channels, ' +
        channels.filter((c) => c.path).length +
        ' mapped destinations.' +
        (snapshot.pending
          ? ' Newer structural intent is pending; using verified applied state.'
          : ''),
    );
  } catch (error) {
    // Old raw-master caches cannot establish applied provenance, even if their JSON is valid.
    let cached;
    try {
      cached = verifiedAppliedSnapshot(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      throw new Error(
        'Applied Discord manifest unavailable and no verified applied cache exists.',
        { cause: error },
      );
    }
    logger.warn(
      'Discord manifest refresh failed; using verified applied revision ' +
        cached.revision +
        ' from ' +
        cached.fetchedAt +
        '.',
      error,
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await refreshDiscordChannels();
