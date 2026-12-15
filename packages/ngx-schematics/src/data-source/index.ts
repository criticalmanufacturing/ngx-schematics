import {
  apply,
  applyTemplates,
  chain,
  filter,
  mergeWith,
  move,
  Rule,
  SchematicsException,
  Tree,
  url
} from '@angular-devkit/schematics';
import { readWorkspace } from '@schematics/angular/utility';
import { strings, getDefaultPath, parseName } from '@criticalmanufacturing/schematics-devkit';
import { Schema } from './schema.js';
import { updateMetadataPackageInfo } from '../utility/metadata.js';
import { updateLibraryAPI } from '../utility/update-library-api.js';
import { getUIPageProductVersion } from '../utility/uipage-product-version.js';

export default function (_options: Schema): Rule {
  return async (tree: Tree) => {
    const workspace = await readWorkspace(tree);
    const project = workspace.projects.get(_options.project);

    if (!project) {
      throw new SchematicsException(`Project "${_options.project}" does not exist.`);
    }

    if (!_options.name) {
      throw new SchematicsException(`Data Source name is required`);
    }

    if (_options.path === undefined) {
      _options.path = getDefaultPath(project);
    }

    const parsedPath = parseName(_options.path, _options.name);
    _options.name = parsedPath.name;
    _options.path = parsedPath.path;

    const typedSettings = getUIPageProductVersion(tree) !== undefined;

    const templateSource = apply(url('./files'), [
      filter(
        (path) =>
          (_options.style !== 'none' || !path.endsWith('.__style__.template')) &&
          (typedSettings || !path.endsWith('.rules.ts.template'))
      ),
      applyTemplates({
        ...strings,
        ..._options,
        typedSettings
      }),
      move(parsedPath.path)
    ]);

    return chain([
      mergeWith(templateSource),
      updateLibraryAPI(project, (path) => !path.endsWith('.rules.ts')),
      updateMetadataPackageInfo(project, {
        dataSources: [strings.classify(_options.name) + 'DataSource'],
        package: _options.project
      })
    ]);
  };
}
