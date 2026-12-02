#!/usr/bin/env node
/**
 * Validate the local Nahj al-Balagha corpus before enabling it in the app.
 * Usage: node tasbih/nahj/validate-corpus.mjs
 *
 * This validator deliberately rejects partial or placeholder records.
 * It does not generate, translate, or repair source text.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const manifestPath = path.join(root, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const errors = [];
const warnings = [];
let total = 0;

if (manifest.schemaVersion !== 1) errors.push('Unsupported schemaVersion.');
if (!manifest.source?.url || !manifest.source?.name) errors.push('Source attribution is incomplete.');
if (!manifest.source?.translation) errors.push('Translator attribution is missing.');

for (const [type, section] of Object.entries(manifest.sections ?? {})) {
  const file = path.join(root, section.recordsFile ?? '');
  if (!fs.existsSync(file)) {
    warnings.push(`${type}: data file not present yet (${section.recordsFile}).`);
    continue;
  }

  let records;
  try {
    records = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    errors.push(`${type}: invalid JSON: ${error.message}`);
    continue;
  }

  if (!Array.isArray(records)) {
    errors.push(`${type}: root value must be an array.`);
    continue;
  }

  total += records.length;
  const seen = new Set();
  for (const [index, record] of records.entries()) {
    const label = `${type}[${index}]`;
    if (record.type !== type) errors.push(`${label}: type must be "${type}".`);
    if (!Number.isInteger(record.number) || record.number < 1) {
      errors.push(`${label}: number must be a positive integer.`);
    } else if (seen.has(record.number)) {
      errors.push(`${label}: duplicate number ${record.number}.`);
    } else {
      seen.add(record.number);
    }
    for (const field of ['arabic', 'persian', 'source']) {
      if (typeof record[field] !== 'string' || record[field].trim().length < 2) {
        errors.push(`${label}: missing or empty ${field}.`);
      }
    }
    if (record.translator !== manifest.source.translation) {
      errors.push(`${label}: translator does not match manifest attribution.`);
    }
    if (record.status && record.status !== 'complete') {
      errors.push(`${label}: record status is not complete.`);
    }
    if (record.arabic?.includes('[متن') || record.persian?.includes('[ترجمه')) {
      errors.push(`${label}: placeholder text is not allowed.`);
    }
  }

  if (records.length !== section.expectedCount) {
    warnings.push(`${type}: expected ${section.expectedCount}, found ${records.length}; verify edition numbering.`);
  }
}

console.log(`Validated records: ${total}`);
for (const warning of warnings) console.warn(`WARNING: ${warning}`);
if (errors.length) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log('No structural errors found.');
  if (total === 0) console.log('Corpus is still empty; reader must remain in source-link/fallback mode.');
}
