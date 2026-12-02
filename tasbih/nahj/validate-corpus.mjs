#!/usr/bin/env node
/**
 * Validate the local Nahj al-Balagha corpus before enabling it in the app.
 * Usage: node tasbih/nahj/validate-corpus.mjs
 *
 * Supported record shape:
 * { type, number, title, translator, source, status,
 *   segments: [{ number, title, arabic, persian }] }
 *
 * Legacy single-passage records with top-level arabic/persian remain readable.
 * This validator never generates, translates, or repairs source text.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const errors = [];
const warnings = [];
let total = 0;

if (manifest.schemaVersion !== 1) errors.push('Unsupported schemaVersion.');
if (!manifest.source?.url || !manifest.source?.name) errors.push('Source attribution is incomplete.');
if (!manifest.source?.translation) errors.push('Translator attribution is missing.');
if (!manifest.source?.translationPolicy) errors.push('Explicit translator verification policy is missing.');
if (!Array.isArray(manifest.source?.excludedStatuses)) errors.push('Excluded translator statuses are not configured.');
if (Array.isArray(manifest.source?.excludedStatuses) && !manifest.source.excludedStatuses.includes('number_mismatch')) errors.push('Manifest must explicitly exclude number_mismatch records.');

for (const [type, section] of Object.entries(manifest.sections ?? {})) {
  const file = path.join(root, section.recordsFile ?? '');
  if (!fs.existsSync(file)) {
    const message = `${type}: data file not present (${section.recordsFile}).`;
    if (manifest.status === 'complete') errors.push(message);
    else warnings.push(message);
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
  const seenRecords = new Set();

  // Release-scope guardrails for the first sermon and first letter.
  // Structural checks only; these do not claim line-by-line human approval.
  const expectedFirstRecord = {
    khutba: { number: 1, source: 'https://fa.balaghah.net/balagha/1-2/', segments: 48 },
    nameh: { number: 1, source: 'https://fa.balaghah.net/balagha/1/', segments: 3 }
  }[type];
  if (expectedFirstRecord) {
    const first = records.find(record => record.number === expectedFirstRecord.number);
    if (!first) {
      errors.push(`${type}: required first-release record ${expectedFirstRecord.number} is missing.`);
    } else {
      if (first.source !== expectedFirstRecord.source) {
        errors.push(`${type}: first-release record source URL does not match the audited source page.`);
      }
      if (!Array.isArray(first.segments) || first.segments.length !== expectedFirstRecord.segments) {
        errors.push(`${type}: first-release record must contain exactly ${expectedFirstRecord.segments} unique segments.`);
      } else {
        const segmentNumbers = first.segments.map(segment => segment.number).sort((a, b) => a - b);
        if (segmentNumbers.some((number, index) => number !== index + 1)) {
          errors.push(`${type}: first-release segment numbers must be continuous from 1 to ${expectedFirstRecord.segments}.`);
        }
      }
      if (first.translatorVerified !== true || first.translator !== manifest.source.translation) {
        errors.push(`${type}: first-release record must retain explicit translator attribution.`);
      }
    }
  }
  for (const [index, record] of records.entries()) {
    const label = `${type}[${index}]`;
    if (record.type !== type) errors.push(`${label}: type must be "${type}".`);
    if (!Number.isInteger(record.number) || record.number < 1) {
      errors.push(`${label}: number must be a positive integer.`);
    } else if (seenRecords.has(record.number)) {
      errors.push(`${label}: duplicate number ${record.number}.`);
    } else {
      seenRecords.add(record.number);
    }
    if (typeof record.source !== 'string' || !/^https:\/\//.test(record.source)) {
      errors.push(`${label}: a precise HTTPS source URL is required.`);
    }
    if (record.translator !== manifest.source.translation) {
      errors.push(`${label}: translator does not match manifest attribution.`);
    }
    if (record.translatorVerified !== true) {
      errors.push(`${label}: translatorVerified must be true based on the same source page.`);
    }
    if (manifest.status === 'complete' && type === 'hekmat' && record.numberVerified !== true) {
      errors.push(`${label}: numberVerified must be true based on an exact source-page title match.`);
    }
    if (record.status !== 'complete') {
      const status = record.status ?? 'missing';
      errors.push(`${label}: record status must be complete (found ${status}).`);
    }
    if (manifest.source?.excludedStatuses?.includes(record.status)) {
      errors.push(`${label}: excluded translator status ${record.status} cannot enter the corpus.`);
    }

    const passages = Array.isArray(record.segments)
      ? record.segments
      : [{ number: 1, arabic: record.arabic, persian: record.persian }];
    if (!passages.length) errors.push(`${label}: at least one segment is required.`);

    const seenSegments = new Set();
    for (const [segmentIndex, segment] of passages.entries()) {
      const segmentLabel = `${label}.segments[${segmentIndex}]`;
      if (!Number.isInteger(segment.number) || segment.number < 1) {
        errors.push(`${segmentLabel}: segment number must be a positive integer.`);
      } else if (seenSegments.has(segment.number)) {
        errors.push(`${segmentLabel}: duplicate segment number ${segment.number}.`);
      } else {
        seenSegments.add(segment.number);
      }
      for (const field of ['arabic', 'persian']) {
        if (typeof segment[field] !== 'string' || segment[field].trim().length < 2) {
          errors.push(`${segmentLabel}: missing or empty ${field}.`);
        }
      }
      if (segment.arabic?.includes('[متن') || segment.persian?.includes('[ترجمه')) {
        errors.push(`${segmentLabel}: placeholder text is not allowed.`);
      }
    }
  }

  if (records.length !== section.expectedCount) {
    const message = `${type}: expected ${section.expectedCount}, found ${records.length}; verify edition numbering.`;
    if (manifest.status === 'complete') errors.push(message);
    else warnings.push(message);
  }
  if (Number.isInteger(section.expectedCount)) {
    for (let number = 1; number <= section.expectedCount; number++) {
      if (!seenRecords.has(number)) {
        const message = `${type}: missing record number ${number}.`;
        if (manifest.status === 'complete') errors.push(message);
        else if (records.length === section.expectedCount) errors.push(message);
      }
    }
  }
}

console.log(`Validated records: ${total}`);
if (Number.isInteger(manifest.records) && manifest.records !== total) {
  warnings.push(`manifest.records says ${manifest.records}, but data files contain ${total}.`);
}
const expectedTotal = Object.values(manifest.sections ?? {}).reduce(
  (sum, section) => sum + (Number.isInteger(section.expectedCount) ? section.expectedCount : 0), 0
);
if (manifest.status === 'complete' && total !== expectedTotal) {
  errors.push(`Manifest cannot be complete: expected ${expectedTotal} records, found ${total}.`);
}
for (const warning of warnings) console.warn(`WARNING: ${warning}`);
if (errors.length) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log('No structural errors found.');
  if (total === 0) console.log('Corpus is still empty; reader must remain in source-link/fallback mode.');
}
