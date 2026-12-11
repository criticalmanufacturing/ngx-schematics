import { Rule } from '@angular-devkit/schematics';
import { configureUIPageCatalog } from '../../utility/uipage-catalog.js';

export default function (): Rule {
  return configureUIPageCatalog();
}
