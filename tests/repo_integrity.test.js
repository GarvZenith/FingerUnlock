// Repository & Packaging Integrity Tests for CollegeMiniProjectWF
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('Required project components and documentation files exist', () => {
  const required = [
    'README.md',
    'FingerUnlock_Design.md',
    'shared/PROTOCOL.md',
    'relay/server.js',
    'FingerUnlockApp/App.js',
    'FingerUnlockApp/crypto.js',
    'FingerUnlockApp/FingerUnlock.apk',
    'windows/FingerUnlockSvc/Program.cs',
    'windows/FingerUnlockSvc/Crypto.cs',
    'windows/FingerUnlockCP/CFingerUnlockProvider.cpp',
    'windows/FingerUnlockCP/CFingerUnlockCredential.cpp',
    'windows/installer/FingerUnlockSvc.exe',
    'windows/installer/FingerUnlockCP.dll',
    'windows/installer/install.ps1',
    'windows/installer/setup.bat',
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required file: ${rel}`);
  }
});

test('FingerUnlockCP.dll binary is identical across build and installer folders', () => {
  const hBuild = sha256(path.join(ROOT, 'windows/FingerUnlockCP/FingerUnlockCP.dll'));
  const hInst = sha256(path.join(ROOT, 'windows/installer/FingerUnlockCP.dll'));
  const hDist = sha256(path.join(ROOT, 'windows/installer/dist/FingerUnlockCP.dll'));
  assert.equal(hBuild, hInst);
  assert.equal(hInst, hDist);
});

test('No live credentials or serviceAccount keys are leaked inside installer directory', () => {
  const installerDir = path.join(ROOT, 'windows/installer');
  const entries = fs.readdirSync(installerDir);
  assert.ok(!entries.includes('serviceAccount.json'), 'Firebase serviceAccount.json must not be in installer');
  assert.ok(!entries.includes('service.ini'), 'Live service.ini must not be pre-bundled in installer');
  assert.ok(!entries.includes('keys.ini'), 'Live keys.ini must not be pre-bundled in installer');
});
