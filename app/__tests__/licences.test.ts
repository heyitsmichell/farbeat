import fs from 'node:fs';
import path from 'node:path';
import licences from '../src/data/licences.json';

describe('bundled licences', () => {
  it('bundles the complete SCOWL notice verbatim', () => {
    const source = path.resolve(__dirname, '..', '..', 'supabase', 'data', 'ladder', 'NOTICE-SCOWL.txt');
    const normalise = (text: string) => text.replace(/\r\n/g, '\n');
    expect(normalise(licences.scowlNotice)).toBe(normalise(fs.readFileSync(source, 'utf8')));
  });

  it('uses LF, lists runtime packages only, and reflows hard-wrapped licence paragraphs', () => {
    const bundlePath = path.resolve(__dirname, '..', 'src', 'data', 'licences.json');
    const nonRuntime = ['@expo/metro', '@expo/local-build-cache-provider', '@expo/fingerprint', '@expo/log-box'];
    const packageNames = licences.dependencies.map((dependency) => dependency.name);
    expect(fs.readFileSync(bundlePath, 'utf8')).not.toContain('\r');
    for (const name of nonRuntime) expect(packageNames).not.toContain(name);

    const mit = licences.dependencies.find((dependency) => dependency.name === '@babel/code-frame');
    expect(mit?.licenseText).toContain('Permission is hereby granted, free of charge, to any person obtaining a copy of this software');
    expect(mit?.licenseText).not.toMatch(/obtaining\n\s+a copy/);
  });
});
