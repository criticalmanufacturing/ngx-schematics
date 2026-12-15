import { Rule } from '@angular-devkit/schematics';
import { configureUIPageCatalog } from '../utility/uipage-catalog.js';

export default function (options: { project?: string; skipInstall?: boolean }): Rule {
  return configureUIPageCatalog(options);
}
