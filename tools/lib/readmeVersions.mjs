/**
 * The root README names one T3X release and the package versions that belong to
 * it. This module is the only place that writes or compares those values.
 */
const badgePattern =
  /<img src="https:\/\/img\.shields\.io\/badge\/alpha-v([^"]+?)%20public-green" alt="public alpha v([^"]+?)" \/>/;
const releasePattern =
  /\[\*\*T3X v[^*]+\*\*\]\(https:\/\/github\.com\/t3x-dev\/t3x-core\/releases\/tag\/t3x-v[^)]+\)/;

export function withReadmeVersions({ readme, productVersion, packages }) {
  if (!badgePattern.test(readme)) {
    throw new Error('README.md must contain the public alpha version badge');
  }

  let next = readme.replace(
    badgePattern,
    `<img src="https://img.shields.io/badge/alpha-v${productVersion}%20public-green" alt="public alpha v${productVersion}" />`
  );
  next = next.replace(
    releasePattern,
    `[**T3X v${productVersion}**](https://github.com/t3x-dev/t3x-core/releases/tag/t3x-v${productVersion})`
  );

  for (const { name, version } of packages) {
    next = next.replace(packageRowPattern(name), `$1${version}$2`);
  }

  return next;
}

export function findReadmeVersionProblems({ readme, productVersion, packages }) {
  const errors = [];
  if (!badgePattern.test(readme)) {
    return ['README.md must include the public alpha version badge.'];
  }
  if (!releasePattern.test(readme)) {
    errors.push('README.md must link the T3X release it describes.');
  }
  for (const { name } of packages) {
    if (!packageRowPattern(name).test(readme)) {
      errors.push(`README.md Versions table must give a version for ${name}.`);
    }
  }
  if (withReadmeVersions({ readme, productVersion, packages }) !== readme) {
    errors.push(
      `README.md versions do not match T3X v${productVersion}. Run pnpm sync-product-display-versions --version ${productVersion}.`
    );
  }
  return errors;
}

// | [`name`](path/) | status | version | use |
function packageRowPattern(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(\\| \\[\`${escaped}\`\\]\\([^)]+\\) \\| [^|\\n]+ \\| )[^|\\n]+?( \\|)`);
}
