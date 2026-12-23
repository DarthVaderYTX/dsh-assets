#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_PORT = 41999;

function parseArguments(argv) {
  const options = { port: DEFAULT_PORT, json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--json') options.json = true;
    else if (argument === '--port') options.port = Number(argv[++index]);
    else if (argument.startsWith('--port=')) options.port = Number(argument.slice('--port='.length));
    else throw new Error(`Unknown argument: ${argument}`);
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error('--port must be an integer between 1 and 65535');
  }
  return options;
}

function help() {
  console.log(`Usage: node tools/pair-info.mjs [--port <n>] [--json]

Prints the current pairing code and LAN URLs for the DSH mobile gateway.
The gateway writes the code to:
  $DSH_HOME/storages/mobile-gateway/pairing.json

The code rotates after a successful pairing and every 30 minutes.
`);
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function lanAddresses() {
  const addresses = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (!entry || entry.internal) continue;
      if (entry.family !== 'IPv4' && entry.family !== 4) continue;
      addresses.push(entry.address);
    }
  }
  return [...new Set(addresses)];
}

function main() {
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
  const root = path.join(dshHome(), 'storages', 'mobile-gateway');
  const pairing = readJson(path.join(root, 'pairing.json'), null);
  const tokens = readJson(path.join(root, 'tokens.json'), []);
  const now = Date.now();
  const valid = pairing
    && typeof pairing.code === 'string'
    && Number.isFinite(pairing.expiresAt)
    && pairing.expiresAt > now;
  const urls = lanAddresses().map((address) => `http://${address}:${options.port}`);
  const result = {
    gateway: 'dsh-mobile-gateway',
    dshHome: dshHome(),
    port: options.port,
    pairing: valid
      ? {
        code: pairing.code,
        expiresAt: new Date(pairing.expiresAt).toISOString(),
        expiresInSeconds: Math.max(0, Math.round((pairing.expiresAt - now) / 1000)),
      }
      : null,
    pairedDevices: Array.isArray(tokens) ? tokens.length : 0,
    urls: [...urls, `http://127.0.0.1:${options.port}`],
  };
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log('DSH mobile gateway pairing');
  console.log(`State directory: ${root}`);
  if (result.pairing) {
    console.log(`Pairing code:    ${result.pairing.code}`);
    console.log(`Expires:         ${new Date(result.pairing.expiresAt).toLocaleString()} (${result.pairing.expiresInSeconds}s)`);
  } else {
    console.log('Pairing code:    not available');
    console.log('Start or reload DSH with dsh-mobile-gateway enabled, then run this again.');
  }
  console.log(`Paired devices:  ${result.pairedDevices}`);
  console.log('LAN addresses:');
  for (const url of result.urls) console.log(`  ${url}`);
}

main();
