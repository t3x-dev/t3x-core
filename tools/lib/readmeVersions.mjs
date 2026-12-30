/**
 * The root README and the developer page name one T3X release. The developer
 * page also lists the package versions that belong to it. This module is the
 * only place that writes or compares those values.
 */
export const README_PATH = 'README.md';
export const DEVELOPER_PAGE_PATH = 'docs/developers.md';

const badgePattern =
  /<img src="https:\/\/img\.shields\.io\/badge\/alpha-v([^"]+?)%20public-3a3e46" alt="public alpha v([^"]+?)" \/>/;
const releasePattern =
  /\[\*\*T3X v[^*]+\*\*\]\(https:\/\/github\.com\/t3x-dev\/t3x-core\/releases\/tag\/t3x-v[^)]+\)/;

export function withReadmeVersion({ text, productVersion }) {
  if (!badgePattern.test(text)) {
    throw new Error(`${README_PATH} must contain the public alpha version badge`);
  }
  return withReleaseLink({ text, productVersion }).replace(
    badgePattern,
    `<img src="https://img.shields.io/badge/alpha-v${productVersion}%20public-3a3e46" alt="public alpha v${productVersion}" />`
  );
}

export function withDeveloperPageVersions({ text, productVersion, packages }) {
  return packages.reduce(
    (next, { name, version }) => next.replace(packageRowPattern(name), `$1${version}$2`),
    withReleaseLink({ text, productVersion })
  );
}

export function findVersionProblems({ readme, developerPage, productVersion, packages }) {
  if (!badgePattern.test(readme)) {
    return [`${README_PATH} must include the public alpha version badge.`];
  }

  const errors = [];
  for (const [file, text] of [
    [README_PATH, readme],
    [DEVELOPER_PAGE_PATH, developerPage],
  ]) {
    if (!releasePattern.test(text)) {
      errors.push(`${file} must link the T3X release it describes.`);
    }
  }
  for (const { name } of packages) {
    if (!packageRowPattern(name).test(developerPage)) {
      errors.push(`${DEVELOPER_PAGE_PATH} Versions table must give a version for ${name}.`);
    }
  }

  const fix = `Run pnpm sync-product-display-versions --version ${productVersion}.`;
  if (withReadmeVersion({ text: readme, productVersion }) !== readme) {
    errors.push(`${README_PATH} does not match T3X v${productVersion}. ${fix}`);
  }
  if (
    withDeveloperPageVersions({ text: developerPage, productVersion, packages }) !== developerPage
  ) {
    errors.push(`${DEVELOPER_PAGE_PATH} does not match T3X v${productVersion}. ${fix}`);
  }
  return errors;
}

function withReleaseLink({ text, productVersion }) {
  return text.replace(
    releasePattern,
    `[**T3X v${productVersion}**](https://github.com/t3x-dev/t3x-core/releases/tag/t3x-v${productVersion})`
  );
}

// | [`name`](path/) | status | version | use |
function packageRowPattern(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(\\| \\[\`${escaped}\`\\]\\([^)]+\\) \\| [^|\\n]+ \\| )[^|\\n]+?( \\|)`);
}
