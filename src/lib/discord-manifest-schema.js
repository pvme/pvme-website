// @ts-nocheck
// Schema validation mirrors pvme-settings manifest v1. No runtime checkout dependency.
// Manifest location and Discord channel types used by validation and refresh.
export const types = { 0: 'text', 2: 'voice', 4: 'category', 5: 'announcement', 10: 'announcement_thread',
  11: 'public_thread', 12: 'private_thread', 13: 'stage', 14: 'directory', 15: 'forum', 16: 'media' };
export const isThread = type => ['announcement_thread', 'public_thread', 'private_thread'].includes(type);
export const validId = id => typeof id === 'string' && /^\d{17,20}$/.test(id);
// Visit categories, channels and threads with their immediate parent.
export function* walkManifest(manifest) {
  function* visit(node, parent = null) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw new Error('Invalid hierarchy node');
    yield { node, parent };
    for (const key of ['channels', 'threads']) {
      if (node[key] !== undefined && !Array.isArray(node[key])) throw new Error(`Invalid ${key}: ${node.id}`);
      for (const child of node[key] || []) yield* visit(child, node);
    }
  }
  for (const node of [...manifest.categories, ...manifest.uncategorised]) yield* visit(node);
}
// Check the schema and hierarchy; optionally check guide paths against a file set.
export function validate(manifest, paths) {
  const errors = [], fail = message => errors.push(message);
  try {
    if (manifest.schemaVersion !== 1 || !validId(manifest.guildId)
      || !['categories', 'uncategorised', 'unresolvedMappings'].every(key => Array.isArray(manifest[key]))) throw new Error('Invalid manifest root');
    const allowed = (node, keys) => {
      for (const key of Object.keys(node)) if (!keys.includes(key)) fail(`Unexpected ${key} on ${node.id || 'manifest'}`);
    };
    allowed(manifest, ['schemaVersion', 'guildId', 'categories', 'uncategorised', 'unresolvedMappings']);
    const ids = new Set();
    for (const { node, parent } of walkManifest(manifest)) {
      if (!validId(node.id) || ids.has(node.id)) fail(`Invalid/duplicate ID: ${node.id}`);
      ids.add(node.id);
      if (typeof node.name !== 'string' || !node.name) fail(`Invalid name: ${node.id}`);
      if (manifest.categories.includes(node)) {
        allowed(node, ['id', 'name', 'channels']);
        if (parent || !Array.isArray(node.channels)) fail(`Invalid category: ${node.id}`);
        continue;
      }
      allowed(node, ['id', 'name', 'type', 'publisherManaged', 'files', 'threads']);
      if (!Object.values(types).includes(node.type) || node.type === 'category') fail(`Invalid type: ${node.id}`);
      if (typeof node.publisherManaged !== 'boolean') fail(`Invalid publisherManaged: ${node.id}`);
      if (isThread(node.type) ? !['text', 'announcement', 'forum', 'media'].includes(parent?.type)
        : parent && !manifest.categories.includes(parent)) fail(`Invalid parent: ${node.id}`);
      if (['forum', 'media'].includes(node.type) && !Array.isArray(node.threads)) fail(`Missing threads: ${node.id}`);
      if (node.threads && !['text', 'announcement', 'forum', 'media'].includes(node.type)) fail(`Invalid threads: ${node.id}`);
      if (node.publisherManaged) {
        if (!['text', 'announcement'].includes(node.type) && !isThread(node.type)) fail(`Unsupported publisher type: ${node.id}`);
        if (!Array.isArray(node.files) || node.files.length !== 1) fail(`Expected one guide per managed destination: ${node.id}`);
      } else if (node.files !== undefined) fail(`Unmanaged destination has files: ${node.id}`);
      for (const file of Array.isArray(node.files) ? node.files : []) {
        if (typeof file !== 'string' || !file || /[\\\0]/.test(file) || /^(\/|[a-z]:)/i.test(file)
          || file.split('/').some(part => !part || part === '.' || part === '..')) fail(`Invalid guide path: ${node.id}`);
        else if (paths && !paths.has(file)) fail(`Guide file missing: ${file}`);
      }
    }
    if (manifest.unresolvedMappings.length) fail(`${manifest.unresolvedMappings.length} unresolved publishing destinations`);
  } catch (error) { fail(error.message); }
  return errors;
}
