// Fail the build when a dependency declares a strong copyleft or unknown
// commercial-incompatible license. This is a guardrail, not a legal opinion:
// rerun a full license audit before release.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulesDir = path.join(root, 'node_modules');
const PACKAGE_EXCEPTIONS = new Set(['messenger-app']);
const STRONG_COPYLEFT = /(^|[^A-Za-z])(A?GPL|SSPL|Commons-Clause|BUSL|UNLICENSED)([^A-Za-z]|$)/i;
const PERMISSIVE = /MIT|BSD|Apache|ISC|0BSD|Unlicense|CC0|OFL|MPL-2\.0|BlueOak|Beerware|CC-BY/i;

function licenseOf(pkg) {
  if (!pkg) return '';
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) {
    return pkg.licenses.map((item) => (typeof item === 'string' ? item : item?.type || '')).join(' OR ');
  }
  return '';
}

const findings = [];

function inspectPackage(packagePath, displayName) {
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  } catch {
    return;
  }
  if (!pkg || PACKAGE_EXCEPTIONS.has(pkg.name)) return;
  const license = licenseOf(pkg);
  if (!license) return;
  // Dual licenses with a permissive branch are acceptable when we choose it.
  if (STRONG_COPYLEFT.test(license) && !PERMISSIVE.test(license)) {
    findings.push({ name: pkg.name || displayName, version: pkg.version || '', license });
  }
}

if (existsSync(modulesDir)) {
  for (const entry of readdirSync(modulesDir)) {
    if (entry.startsWith('.')) continue;
    const entryPath = path.join(modulesDir, entry);
    let stat;
    try {
      stat = statSync(entryPath);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    if (entry.startsWith('@')) {
      for (const child of readdirSync(entryPath)) {
        inspectPackage(path.join(entryPath, child, 'package.json'), `${entry}/${child}`);
      }
      continue;
    }
    inspectPackage(path.join(entryPath, 'package.json'), entry);
  }
}

if (findings.length > 0) {
  console.error('Dependencies with copyleft/incompatible licenses:');
  for (const finding of findings) {
    console.error(`- ${finding.name}@${finding.version}: ${finding.license}`);
  }
  console.error('Resolve or get legal approval before shipping.');
  process.exit(1);
}

console.log('License check passed: no strong-copyleft dependency licenses found in node_modules.');
