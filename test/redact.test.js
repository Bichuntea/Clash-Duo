import test from 'node:test';
import assert from 'node:assert/strict';
import { redactDiagnostic } from '../src/redact.js';

test('diagnostics omit URLs, credentials and UUIDs', () => {
  const result = redactDiagnostic('bad https://provider.example/sub?token=fictional password:fictional 00000000-0000-4000-8000-000000000000');
  assert.doesNotMatch(result, /provider\.example|fictional|00000000-0000/);
});
