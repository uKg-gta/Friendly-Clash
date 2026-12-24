const { withGradleProperties } = require('@expo/config-plugins');

const GRADLE_JVM_ARGS = '-Xmx3072m -XX:MaxMetaspaceSize=1024m';

function upsertGradleProperty(properties, key, value) {
  let updated = false;
  const next = [];
  for (const item of properties) {
    if (item && item.type === 'property' && item.key === key) {
      if (!updated) {
        next.push({ ...item, value });
        updated = true;
      }
      continue;
    }
    next.push(item);
  }
  if (!updated) {
    next.push({ type: 'property', key, value });
  }
  return next;
}

function applyGradleProperties(properties, options = {}) {
  const isCi = options.ci ?? process.env.CI === 'true';
  let next = upsertGradleProperty(properties, 'org.gradle.jvmargs', GRADLE_JVM_ARGS);
  if (isCi) {
    next = upsertGradleProperty(next, 'org.gradle.daemon', 'false');
  }
  return next;
}

function withGradleJvmArgs(config) {
  return withGradleProperties(config, (mod) => {
    mod.modResults = applyGradleProperties(mod.modResults);
    return mod;
  });
}

withGradleJvmArgs.GRADLE_JVM_ARGS = GRADLE_JVM_ARGS;
withGradleJvmArgs.applyGradleProperties = applyGradleProperties;

module.exports = withGradleJvmArgs;
