#!/usr/bin/env node
import { spawn } from 'node:child_process';

const DEFAULT_PORT = 41999;

function help() {
  console.log(`Usage: node tools/remote-pair.mjs [--port <n>] [--tool auto|cloudflared|pinggy]

Starts an HTTPS quick tunnel in front of the local gateway so a phone outside the
LAN can pair with it. cloudflared is tried first, then pinggy over ssh.

The tunnel process is owned by this script; press Ctrl+C to stop it. A quick
tunnel URL is temporary and can change every time the script runs.
`);
}

function parseArguments(argv) {
  const options = { port: DEFAULT_PORT, tool: 'auto' };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--port') options.port = Number(argv[++index]);
    else if (argument.startsWith('--port=')) options.port = Number(argument.slice('--port='.length));
    else if (argument === '--tool') options.tool = argv[++index];
    else if (argument.startsWith('--tool=')) options.tool = argument.slice('--tool='.length);
    else throw new Error(`Unknown argument: ${argument}`);
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error('--port must be an integer between 1 and 65535');
  }
  if (!['auto', 'cloudflared', 'pinggy'].includes(options.tool)) {
    throw new Error('--tool must be auto, cloudflared or pinggy');
  }
  return options;
}

function urlFrom(text) {
  const match = text.match(/https:\/\/[^\s"'<>]+/);
  if (!match) return null;
  return match[0].replace(/[),.;]+$/, '');
}

function tryCloudflared(port) {
  return new Promise((resolve, reject) => {
    const child = spawn('cloudflared', [
      'tunnel',
      '--no-autoupdate',
      '--url',
      `http://127.0.0.1:${port}`,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let resolved = false;
    let buffer = '';
    const timer = setTimeout(() => {
      if (!resolved) {
        child.kill();
        reject(new Error('cloudflared did not print a URL in time'));
      }
    }, 30000);
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const url = urlFrom(buffer);
      if (url && !resolved) {
        resolved = true;
        clearTimeout(timer);
        resolve({ child, url });
      }
      if (buffer.length > 64 * 1024) buffer = buffer.slice(-16 * 1024);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('error', (error) => {
      if (resolved) return;
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      if (resolved) return;
      clearTimeout(timer);
      reject(new Error(`cloudflared exited before printing a URL (code ${code})`));
    });
  });
}

function tryPinggy(port) {
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', [
      '-p', '443',
      '-o', 'StrictHostKeyChecking=no',
      '-o', 'ServerAliveInterval=30',
      '-R0:127.0.0.1:' + String(port),
      'a.pinggy.io',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let resolved = false;
    let buffer = '';
    const timer = setTimeout(() => {
      if (!resolved) {
        child.kill();
        reject(new Error('pinggy did not print a URL in time'));
      }
    }, 30000);
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const url = urlFrom(buffer);
      if (url && !resolved) {
        resolved = true;
        clearTimeout(timer);
        resolve({ child, url });
      }
      if (buffer.length > 64 * 1024) buffer = buffer.slice(-16 * 1024);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.once('error', (error) => {
      if (resolved) return;
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      if (resolved) return;
      clearTimeout(timer);
      reject(new Error(`pinggy exited before printing a URL (code ${code})`));
    });
  });
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message || error));
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    help();
    return;
  }
  const attempts = options.tool === 'auto'
    ? [['cloudflared', tryCloudflared], ['pinggy', tryPinggy]]
    : [[options.tool, options.tool === 'cloudflared' ? tryCloudflared : tryPinggy]];
  let running = null;
  const errors = [];
  for (const [label, attempt] of attempts) {
    try {
      running = await attempt(options.port);
      console.error(`[remote-pair] ${label} started`);
      break;
    } catch (error) {
      errors.push(`${label}: ${String(error && error.message || error)}`);
      console.error(`[remote-pair] ${label} unavailable: ${String(error && error.message || error)}`);
    }
  }
  if (!running) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log(`Tunnel URL: ${running.url}`);
  console.log('In the app, enter that https URL and the pairing code from tools/pair-info.mjs.');
  console.log('The tunnel exposes the gateway to the internet; stop it when you are done.');
  const child = running.child;
  const stop = () => {
    try {
      child.kill();
    } catch {
      // Already gone.
    }
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', () => process.exit(0));
}

main();
