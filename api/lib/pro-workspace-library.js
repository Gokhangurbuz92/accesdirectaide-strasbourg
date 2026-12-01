/**
 * R11-P — the server's copy of the two code-versioned libraries of the adaptive workspace (read once from data/reference/, shipped with the function:
 * vercel.json includeFiles « data/**\/*.json »). Validation rules: src/lib/proWorkspaceLibrary.js (the unit gate runs them on every change).
 */
import fs from 'node:fs';
import path from 'node:path';

/** @type {any} */ let occupations = null;
/** @type {any} */ let templates = null;

/** @param {string} [root] @returns {import('../../src/lib/proWorkspaceComposition.js').OccupationLibrary & { families: any[], hybrids: any[], schema: string }} */
export function occupationLibrary(root = process.cwd()) {
  if (!occupations) occupations = JSON.parse(fs.readFileSync(path.join(root, 'data/reference/pro-occupations.v1.json'), 'utf8'));
  return occupations;
}

/** @param {string} [root] @returns {import('../../src/lib/proOrgTemplatePlan.js').TemplatesDoc & { schema: string }} */
export function orgTemplates(root = process.cwd()) {
  if (!templates) templates = JSON.parse(fs.readFileSync(path.join(root, 'data/reference/pro-org-templates.v1.json'), 'utf8'));
  return templates;
}

/** @param {string} code */
export const libraryFunction = (code) => occupationLibrary().functions.find((f) => f.code === code) || null;
/** @param {string} code */
export const libraryResponsibility = (code) => occupationLibrary().responsibilities.find((r) => r.code === code) || null;
/** @param {string | null | undefined} key */
export const orgTemplate = (key) => (key ? orgTemplates().templates.find((t) => t.key === key) || null : null);
