import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = path.resolve(appDir, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(appDir, 'package-lock.json'), 'utf8'));
const normalizeLineEndings = (text) => text.replace(/\r\n?/g, '\n');
const scowlNotice = normalizeLineEndings(fs.readFileSync(path.join(repoDir, 'supabase', 'data', 'ladder', 'NOTICE-SCOWL.txt'), 'utf8'));
const manifestDependencies = Object.keys(manifest.dependencies ?? {}).sort();
const lockDependencies = Object.keys(lock.packages?.['']?.dependencies ?? {}).sort();
if (JSON.stringify(manifestDependencies) !== JSON.stringify(lockDependencies)) {
  throw new Error('package.json production dependencies do not match package-lock.json');
}
const nonRuntimePackages = new Set([
  '@expo/fingerprint',
  '@expo/local-build-cache-provider',
  '@expo/log-box',
  '@expo/metro',
]);

function resolvePackage(from, name) {
  if (!from) {
    const rootPackage = `node_modules/${name}`;
    return lock.packages?.[rootPackage] ? rootPackage : null;
  }
  let directory = from;
  while (true) {
    const candidate = directory === '.' ? path.posix.join('node_modules', name) : path.posix.join(directory, 'node_modules', name);
    if (lock.packages?.[candidate]) return candidate;
    if (directory === '.') return null;
    directory = path.posix.dirname(directory);
  }
}

const packageEntries = [];
const visited = new Set();
const pending = manifestDependencies.map((name) => {
  const key = resolvePackage('', name);
  if (!key) throw new Error(`Locked production dependency is missing: ${name}`);
  return key;
});
while (pending.length) {
  const packageKey = pending.pop();
  if (visited.has(packageKey)) continue;
  const metadata = lock.packages[packageKey];
  if (!metadata || metadata.dev === true || metadata.extraneous === true) continue;
  const packageDir = path.resolve(appDir, packageKey);
  if (!fs.existsSync(packageDir)) {
    if (metadata.optional === true || metadata.devOptional === true) continue;
    throw new Error(`Locked production dependency is missing from node_modules: ${packageKey}`);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
  if (nonRuntimePackages.has(pkg.name)) continue;
  visited.add(packageKey);
  packageEntries.push([packageKey, metadata, pkg, packageDir]);

  const dependencies = Object.keys(metadata.dependencies ?? {}).map((name) => ({ name, optional: false }));
  dependencies.push(...Object.keys(metadata.optionalDependencies ?? {}).map((name) => ({ name, optional: true })));
  for (const { name, optional } of dependencies) {
    const dependencyKey = resolvePackage(packageKey, name);
    if (dependencyKey) pending.push(dependencyKey);
    else if (!optional) throw new Error(`Locked dependency ${name} is missing from ${packageKey}`);
  }
}
packageEntries.sort(([a], [b]) => a.localeCompare(b));

function declaredLicense(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) {
    return pkg.licenses.map((entry) => typeof entry === 'string' ? entry : entry?.type).filter(Boolean).join(' OR ');
  }
  return '';
}

function licenseTextFiles(packageDir, license) {
  const seeLicense = /SEE LICENSE IN\s+(.+)/i.exec(license);
  if (seeLicense) {
    const target = path.resolve(packageDir, seeLicense[1].trim().replace(/^["']|["']$/g, ''));
    if (!target.startsWith(`${packageDir}${path.sep}`) || !fs.existsSync(target)) {
      throw new Error(`Cannot locate declared licence file for ${packageDir}: ${seeLicense[1]}`);
    }
    return [target];
  }

  const isLicenseFile = (name) => /^(?:licen[cs]e|copying|notice)(?:[._-].*)?$/i.test(name);
  const files = [];
  for (const entry of fs.readdirSync(packageDir, { withFileTypes: true })) {
    if (entry.isFile() && isLicenseFile(entry.name)) files.push(path.join(packageDir, entry.name));
  }
  const licensesDir = path.join(packageDir, 'licenses');
  if (fs.existsSync(licensesDir) && fs.statSync(licensesDir).isDirectory()) {
    for (const entry of fs.readdirSync(licensesDir, { withFileTypes: true })) {
      if (entry.isFile() && isLicenseFile(entry.name)) files.push(path.join(licensesDir, entry.name));
    }
  }
  return files.sort((a, b) => a.localeCompare(b));
}

function reflowLicenseText(text) {
  return normalizeLineEndings(text)
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.split('\n').map((line) => line.trim()).filter(Boolean).join(' '))
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

const dependenciesByIdentity = new Map();
for (const [_packageKey, _metadata, pkg, packageDir] of packageEntries) {
  const files = licenseTextFiles(packageDir, declaredLicense(pkg));
  const licenseText = files.length
    ? files.map((file) => `--- ${path.relative(packageDir, file)} ---\n${reflowLicenseText(fs.readFileSync(file, 'utf8'))}`).join('\n\n')
    : null;
  const dependency = {
    name: pkg.name,
    version: pkg.version,
    license: declaredLicense(pkg) || (licenseText ? 'See included licence text' : 'NOASSERTION'),
    licenseText,
  };
  dependenciesByIdentity.set(`${dependency.name}@${dependency.version}`, dependency);
}
const dependencies = [...dependenciesByIdentity.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

const output = path.join(appDir, 'src', 'data', 'licences.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
const outputText = `${JSON.stringify({ scowlNotice, dependencies }, null, 2)}\n`;
fs.writeFileSync(output, normalizeLineEndings(outputText), 'utf8');
console.log(`Generated ${dependencies.length} dependency licence entries at ${path.relative(appDir, output)}`);
