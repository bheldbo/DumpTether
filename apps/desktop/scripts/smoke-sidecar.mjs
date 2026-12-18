import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const binary = process.platform === 'win32' ? 'dumptether-api.exe' : 'dumptether-api';
const executable = process.argv[2] ?? fileURLToPath(new URL('../src-tauri/target/release/' + binary, import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'dumptether-preview-'));
try {
  const task = await run(async (request) => {
    const board = await request('/api/workspaces', { name: 'Release check' });
    const created = await request('/api/tasks', { title: 'Survives restart' }, board.id);
    return { boardId: board.id, taskId: created.id };
  });
  await run(async (request) => {
    const detail = await request('/api/tasks/' + task.taskId, undefined, task.boardId);
    assert.equal(detail.title, 'Survives restart');
  });
  console.log('Desktop sidecar passed bootstrap, login, SQLite write and restart checks.');
} finally {
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}

async function run(check) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  await new Promise(resolve => server.close(resolve));
  const token = randomBytes(32).toString('hex');
  const child = spawn(executable, [
    '--environment', 'Desktop', '--urls', origin,
    '--Desktop:BootstrapToken', token,
    '--Database:Provider', 'Sqlite', '--Database:ApplyMigrationsOnStartup', 'true',
    '--Database:Sqlite:Path', join(profile, 'preview.db'),
    '--DataProtection:KeysPath', join(profile, 'keys'),
    '--Desktop:CloudLiveRelayEnabled', 'true',
    '--Auth:RequireAuthentication', 'true', '--Auth:AllowGuestSessions', 'false',
    '--Auth:SignupMode', 'Closed', '--Auth:EnableDevelopmentLogin', 'false',
    '--Auth:EnableLocalDesktopLogin', 'true', '--EmailConfirmation:Enabled', 'false',
    '--Email:Provider', 'None', '--Mfa:Email:Enabled', 'false',
    '--OAuth:Microsoft:Enabled', 'false', '--Cors:AllowedOrigins:0', 'http://tauri.localhost',
  ], { cwd: profile, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] });
  await once(child, 'spawn');
  const closed = once(child, 'close');
  try {
    const deadline = Date.now() + 30000;
    while (true) {
      if (child.exitCode !== null) throw new Error('Sidecar exited during startup');
      const response = await fetch(origin + '/api/auth/local-desktop', {
        method: 'POST', signal: AbortSignal.timeout(2000),
      }).catch(() => null);
      if (response) {
        assert.equal(response.status, 401, 'Missing bootstrap token should be rejected');
        break;
      }
      if (Date.now() > deadline) throw new Error('Sidecar startup timed out');
      await delay(200);
    }

    const headers = { 'X-DumpTether-Desktop-Bootstrap': token, 'Content-Type': 'application/json' };
    async function request(path, body, workspaceId) {
      const response = await fetch(origin + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: workspaceId ? { ...headers, 'X-DumpTether-Workspace-Id': workspaceId } : headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      assert.ok(response.ok, path + ' returned HTTP ' + response.status);
      return response.json();
    }
    const login = await request('/api/auth/local-desktop', {});
    assert.ok(login.sessionToken);
    headers.Authorization = 'Bearer ' + login.sessionToken;
    return await check(request);
  } finally {
    child.kill();
    const forceStop = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      await closed;
    } finally {
      clearTimeout(forceStop);
    }
  }
}
