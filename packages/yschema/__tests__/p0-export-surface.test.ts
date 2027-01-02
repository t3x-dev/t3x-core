import { describe, expect, it } from 'vitest';
import * as yschema from '../src/index';

describe('YSchema public export surface', () => {
  it('exposes only the reviewed runtime API', () => {
    expect(Object.keys(yschema).sort()).toEqual([
      'ITEM_KEY_PATTERN',
      'SCHEMA_FORMATS',
      'SCHEMA_KEY_PATTERN',
      'builtInEsphomeDeviceCoreArtifact',
      'builtInEsphomeDeviceModules',
      'builtInPrdCoreArtifact',
      'builtInPrdModules',
      'builtInPromptCoreArtifact',
      'builtInPromptModules',
      'builtInSkillCoreArtifact',
      'builtInSkillModules',
      'builtInYSchemaCores',
      'builtInYSchemaModules',
      'canonicalizeCompositionValue',
      'checkSchemaFit',
      'compileYSchemaComposition',
      'compileYSchemaCompositionV2',
      'defaultEsphomeDeviceCompositionModuleOrder',
      'defaultPrdCompositionModuleOrder',
      'defaultPromptCompositionModuleOrder',
      'defaultSkillCompositionModuleOrder',
      'diffValidationResults',
      'diffYSchemas',
      'generatePromptContract',
      'isItemKey',
      'isMissingIssue',
      'isSchemaKey',
      'normalizeYSchemaObject',
      'parseYSchema',
      'renderComposedYSchemaMarkdown',
      'renderYSchemaMarkdown',
      'resolveSchemaMode',
      'schemaFormat',
      'sha256CompositionValue',
      't3xPrdP0Fixtures',
      't3xPromptP0Fixtures',
      't3xSkillP0Fixtures',
      'validateTree',
    ]);
  });
});
