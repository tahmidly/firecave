"use client";

/**
 * Tiny event bus between the places that change synced data and the cloud-sync engine (lib/cloud.ts).
 * Kept separate so transport/theme/settings code doesn't import Firebase.
 */

const LOCAL = "firecave:local-change";
/** Fired after cloud data was written into this device, so open screens re-read settings, theme and prefs. */
export const CLOUD_APPLIED = "firecave:cloud-applied";

export function emitLocalChange(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LOCAL));
}

export function onLocalChange(cb: () => void): () => void {
  window.addEventListener(LOCAL, cb);
  return () => window.removeEventListener(LOCAL, cb);
}

export function emitCloudApplied(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CLOUD_APPLIED));
}

export function onCloudApplied(cb: () => void): () => void {
  window.addEventListener(CLOUD_APPLIED, cb);
  return () => window.removeEventListener(CLOUD_APPLIED, cb);
}
