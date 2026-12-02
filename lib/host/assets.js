/**
 * Project asset helpers shared by the LaTeX parser and the RPC layer.
 * Image sources are served by the /paperread/assets/project route, addressed by
 * the absolute project root (base64url) and the path relative to it.
 */

export function encodeRoot(root) {
  return Buffer.from(String(root), 'utf8').toString('base64url');
}

export function decodeRoot(encoded) {
  return Buffer.from(String(encoded), 'base64url').toString('utf8');
}

export function projectAssetUrl(root, relPath) {
  if (!root || !relPath) return '';
  return `/paperread/assets/project?root=${encodeRoot(root)}&path=${encodeURIComponent(relPath)}`;
}
