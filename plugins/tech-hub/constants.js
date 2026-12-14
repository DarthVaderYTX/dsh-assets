/** Shared constants for the TechHub host half. */

export const PLUGIN_NAME = 'tech-hub';
export const API_PREFIX = '/techhub/api';
export const STORE_VERSION = 1;

/** Request/limit ceilings. Keep in sync with README and the client pre-checks. */
export const MAX_BODY_BYTES = 64 * 1024 * 1024;
export const MAX_ASSET_BODY_BYTES = 96 * 1024 * 1024;
export const MAX_IMPORT_BYTES = 512 * 1024 * 1024;
export const MAX_RUNS = 20;
export const MAX_LOG_CHARS = 160_000;
export const MAX_STAGE_TIMEOUT_SEC = 86_400;
/** Limits for a stage's submitted file/folder (Aether-style module asset). */
export const MAX_STAGE_ASSET_FILES = 1_000;
export const MAX_STAGE_ASSET_BYTES = 64 * 1024 * 1024;

export const THEME_IDS = new Set(['default', 'blue', 'emerald', 'amber', 'violet', 'rose']);
export const LANGUAGE_IDS = new Set(['auto', 'zh', 'en']);

export const SKILL_NAME = 'tech-hub';
export const SKILL_DESCRIPTION =
  'Operate the TechHub evaluation plugin: manage datasets, templates, tasks, runs, workspace bundles, themes, language and documentation.';
export const SKILL_WHEN_TO_USE =
  'Use when asked to create, edit, delete, run or inspect TechHub datasets, templates, tasks, experiment runs, workspace exports/imports, or TechHub settings/docs.';

/** Port value types, mirroring Aether's module ports. `string` is the universal sink. */
export const VALUE_TYPES = ['string', 'number', 'boolean', 'json', 'file', 'directory'];
export const PARAMETER_TYPES = ['string', 'number', 'boolean', 'json'];
export const OUTPUT_TYPES = ['file', 'directory'];
/** Placeholders a stage command may always use, without declaring a port. */
export const STAGE_BUILTINS = [
  'run_id',
  'run_dir',
  'task_id',
  'task_name',
  'group_id',
  'group_name',
  'group_role',
  'stage_id',
  'stage_name',
  'stage_dir',
  'input_dir',
  'output_dir',
  'workspace',
  'work_dir',
  'dataset_path',
  'dataset_format',
];
