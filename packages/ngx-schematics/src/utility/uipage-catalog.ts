import { dirname, join, normalize, relative } from '@angular-devkit/core';
import { chain, Rule, SchematicsException, Tree } from '@angular-devkit/schematics';
import {
  createSourceFile,
  getEntryFilePath,
  JSONFile,
  ProjectType,
  UIPAGE_LIBRARY_BUILDER,
  UIPAGE_PACKAGE_TARGET
} from '@criticalmanufacturing/schematics-devkit';
import { readWorkspace, writeWorkspace } from '@schematics/angular/utility';
import {
  addDependency,
  DependencyType,
  getDependency,
  InstallBehavior
} from '@schematics/angular/utility/dependency';
import { SyntaxKind } from 'ts-morph';
import { getMetadataFilePath } from './metadata.js';

const SDK = '@criticalmanufacturing/uipage-sdk';
const GENERATOR = '@criticalmanufacturing/uipage-catalog-generator';
const CATALOG = 'uipageCatalog';
const GENERATED_CATALOG = 'src/generated-uipage-catalog/catalog.js';

function setCatalogExport(tree: Tree, entryFile: string, root: string): void {
  const declaration = createSourceFile(tree, entryFile);
  if (!declaration) {
    throw new SchematicsException(`Cannot find library entry point ${entryFile}.`);
  }
  const treeRoot = normalize('/');
  const module = relative(dirname(join(treeRoot, entryFile)), join(treeRoot, root, GENERATED_CATALOG));
  const specifier = module.startsWith('.') ? module : './' + module;
  if (!declaration.getExportDeclarations().some((entry) =>
    entry.getModuleSpecifierValue() === specifier &&
    entry.getNamedExports().some((symbol) => symbol.getName() === CATALOG)
  )) {
    declaration.addExportDeclaration({ namedExports: [CATALOG], moduleSpecifier: specifier });
    tree.overwrite(entryFile, declaration.getFullText());
  }
}

function exposeFromMetadata(tree: Tree, path: string): void {
  const source = createSourceFile(tree, path);
  if (!source) return;
  const loader = source.getClasses().flatMap((node) => node.getGetAccessors())
    .find((accessor) => accessor.getName() === 'packageInfo')
    ?.getDescendantsOfKind(SyntaxKind.PropertyAssignment)
    .find((property) => property.getName() === 'loader');
  if (!loader) {
    return;
  }
  const original = loader.getText();
  const updated = original.replace(
    /(webpackExports:\s*)(\[[^\]]*\]|["'][^"']*["'])/,
    (hint, prefix: string, entries: string) => {
      const names = [...entries.matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
      return names.includes(CATALOG) ? hint : prefix + JSON.stringify([...names, CATALOG]);
    }
  );
  if (updated !== original) {
    loader.replaceWithText(updated);
    tree.overwrite(path, source.getFullText());
  }
}

/** Adds catalog generation to new or existing Product customization libraries. */
export function configureUIPageCatalog(options: {
  project?: string;
  skipInstall?: boolean;
  skipPackageJson?: boolean;
} = {}): Rule {
  return async (tree: Tree) => {
    const sdk = getDependency(tree, SDK)?.version;
    const generator = getDependency(tree, GENERATOR)?.version;
    const product = getDependency(tree, 'cmf-mes-ui')?.version ??
      getDependency(tree, 'cmf-core-ui')?.version ?? getDependency(tree, 'cmf-core-dashboards')?.version;
    const release = /^(?:[~^])?(\d+)\.(\d+)\./.exec(product ?? '');
    const compatible = release && (Number(release[1]) > 12 ||
      (Number(release[1]) === 12 && Number(release[2]) >= 1));
    if (!(sdk || generator || compatible) || (options.skipPackageJson && (!sdk || !generator))) {
      return;
    }
    const version = [sdk, generator, compatible ? product : undefined]
      .find((specifier) => /^(?:[~^])?\d+\.\d+\./.test(specifier ?? ''));
    if ((!sdk || !generator) && !version) {
      throw new SchematicsException(`Declare both ${SDK} and ${GENERATOR} when using local packages.`);
    }

    const workspace = await readWorkspace(tree);
    let configured = false;
    for (const [name, project] of workspace.projects) {
      if ((options.project && name !== options.project) ||
          project.extensions['projectType'] !== ProjectType.Library) continue;
      const build = project.targets.get('build');
      const metadata = getMetadataFilePath(tree, project);
      const entryFile = getEntryFilePath(tree, project, '');
      if (!build || !metadata || !entryFile) continue;
      if (build.builder !== UIPAGE_LIBRARY_BUILDER) {
        if (!['@angular/build:library', '@angular/build:ng-packagr', '@angular-devkit/build-angular:ng-packagr']
          .includes(build.builder)) continue;
        if (project.targets.has(UIPAGE_PACKAGE_TARGET)) {
          throw new SchematicsException(`Cannot configure ${name} because it already has a ${UIPAGE_PACKAGE_TARGET} target.`);
        }
        project.targets.add({ name: UIPAGE_PACKAGE_TARGET, builder: build.builder });
        // The Angular CLI uses the project option to select the workspace project.
        for (const settings of [build.options, ...Object.values(build.configurations ?? {})]) {
          if (settings?.project !== undefined) {
            settings.ngPackage = settings.project;
            delete settings.project;
          }
        }
        build.builder = UIPAGE_LIBRARY_BUILDER;
      }
      setCatalogExport(tree, entryFile, project.root);
      exposeFromMetadata(tree, metadata);
      if (!options.skipPackageJson) {
        const manifest = new JSONFile(tree, join(normalize(project.root), 'package.json'));
        if (manifest.get(['peerDependencies', SDK]) === undefined) {
          manifest.modify(['peerDependencies', SDK], version ?? '*');
        }
      }
      configured = true;
    }
    if (!configured) {
      return;
    }
    await writeWorkspace(tree, workspace);
    const ignore = tree.exists('.gitignore') ? tree.readText('.gitignore') : '';
    const pattern = '**/src/generated-uipage-catalog/';
    if (!ignore.split(/\r?\n/).includes(pattern)) {
      const content = ignore + (ignore && !ignore.endsWith('\n') ? '\n' : '') + pattern + '\n';
      if (tree.exists('.gitignore')) tree.overwrite('.gitignore', content);
      else tree.create('.gitignore', content);
    }
    if (options.skipPackageJson) {
      return;
    }
    const install = options.skipInstall ? InstallBehavior.None : InstallBehavior.Auto;
    return chain([
      ...(!sdk && version ? [addDependency(SDK, version, { type: DependencyType.Default, install })] : []),
      ...(!generator && version ? [addDependency(GENERATOR, version, { type: DependencyType.Dev, install })] : [])
    ]);
  };
}
