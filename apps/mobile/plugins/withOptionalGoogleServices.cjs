const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const GOOGLE_SERVICES_FILENAME = 'google-services.json';

function parseGoogleServicesJson(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  const parsed = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== 'object' || !parsed.project_info) {
    throw new Error('GOOGLE_SERVICES_JSON is not a valid Firebase google-services.json payload.');
  }
  return trimmed;
}

function withOptionalGoogleServices(config) {
  const projectRoot = config._internal?.projectRoot || process.cwd();
  const targetPath = join(projectRoot, GOOGLE_SERVICES_FILENAME);

  if (!existsSync(targetPath) && process.env.GOOGLE_SERVICES_JSON) {
    const validated = parseGoogleServicesJson(process.env.GOOGLE_SERVICES_JSON);
    if (validated) {
      writeFileSync(targetPath, validated, 'utf8');
    }
  }

  if (existsSync(targetPath)) {
    config.android = {
      ...(config.android ?? {}),
      googleServicesFile: `./${GOOGLE_SERVICES_FILENAME}`,
    };
  }

  return config;
}

module.exports = withOptionalGoogleServices;
