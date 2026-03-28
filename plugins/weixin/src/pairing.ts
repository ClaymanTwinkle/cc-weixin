/**
 * Pairing code + allowlist access control.
 * Pending pairings are persisted to disk so they can be confirmed from a different process.
 */

import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomInt } from "node:crypto";
import { getStateDir } from "./accounts.js";

export interface AccessConfig {
  policy: "pairing" | "allowlist" | "disabled";
  allowFrom: string[];
}

interface PendingEntry {
  userId: string;
  expiresAt: number;
}

function configPath(): string {
  return join(getStateDir(), "access.json");
}

function pendingPath(): string {
  return join(getStateDir(), "pending-pairings.json");
}

function loadPending(): Record<string, PendingEntry> {
  const p = pendingPath();
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, "utf-8"));
  } catch {
    return {};
  }
}

function savePending(data: Record<string, PendingEntry>): void {
  writeFileSync(pendingPath(), JSON.stringify(data, null, 2), "utf-8");
  chmodSync(pendingPath(), 0o600);
}

export function loadAccessConfig(): AccessConfig {
  const p = configPath();
  if (!existsSync(p)) {
    return { policy: "pairing", allowFrom: [] };
  }
  try {
    return JSON.parse(readFileSync(p, "utf-8")) as AccessConfig;
  } catch {
    return { policy: "pairing", allowFrom: [] };
  }
}

export function saveAccessConfig(config: AccessConfig): void {
  writeFileSync(configPath(), JSON.stringify(config, null, 2), "utf-8");
  chmodSync(configPath(), 0o600);
}

export function isAllowed(userId: string): boolean {
  const config = loadAccessConfig();
  if (config.policy === "disabled") return true;
  return config.allowFrom.includes(userId);
}

/** Generate a 6-digit pairing code for a user */
export function addPendingPairing(userId: string): string {
  const pending = loadPending();
  const now = Date.now();

  // Clean expired
  for (const code of Object.keys(pending)) {
    if (pending[code].expiresAt < now) delete pending[code];
  }

  // Check if user already has a pending code
  for (const [code, entry] of Object.entries(pending)) {
    if (entry.userId === userId) {
      savePending(pending);
      return code;
    }
  }

  const code = String(randomInt(100000, 1000000));
  pending[code] = { userId, expiresAt: now + 10 * 60 * 1000 }; // 10 min
  savePending(pending);
  return code;
}

/** Confirm a pairing code, returns userId if valid */
export function confirmPairing(code: string): string | null {
  const pending = loadPending();
  const entry = pending[code];
  if (!entry || entry.expiresAt < Date.now()) {
    delete pending[code];
    savePending(pending);
    return null;
  }
  delete pending[code];
  savePending(pending);

  const config = loadAccessConfig();
  if (!config.allowFrom.includes(entry.userId)) {
    config.allowFrom.push(entry.userId);
    saveAccessConfig(config);
  }
  return entry.userId;
}
