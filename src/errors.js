export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function assert(condition, message) {
  if (!condition) throw new ConfigError(message);
}
