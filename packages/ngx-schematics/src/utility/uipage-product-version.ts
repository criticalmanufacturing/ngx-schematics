import { Tree } from '@angular-devkit/schematics';
import { JSONFile } from '@criticalmanufacturing/schematics-devkit';
import { getDependency } from '@schematics/angular/utility/dependency';

/** Returns the Product version that provides the UIPage catalog contract. */
export function getUIPageProductVersion(tree: Tree): string | undefined {
  const product = ['cmf-mes-ui', 'cmf-core-ui', 'cmf-core-dashboards']
    .map((name) => getDependency(tree, name))
    .find((dependency) => dependency !== null);

  if (!product) return undefined;

  const versionPattern = /^(?:[~^])?(\d+)\.(\d+)\./;
  let version = product.version;
  if (!versionPattern.test(version)) {
    const lockedVersion = tree.exists('/package-lock.json')
      ? new JSONFile(tree, '/package-lock.json').get([
          'packages',
          'node_modules/' + product.name,
          'version'
        ])
      : undefined;
    const releaseTag = /^release-(\d{2})(\d)(\d)$/.exec(version);
    if (typeof lockedVersion === 'string') {
      version = lockedVersion;
    } else if (releaseTag) {
      version = releaseTag.slice(1).join('.');
    }
  }

  const release = versionPattern.exec(version);
  if (
    release &&
    (Number(release[1]) > 12 || (Number(release[1]) === 12 && Number(release[2]) >= 1))
  ) {
    return version;
  }
}
