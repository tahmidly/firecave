"use client";

import { useCallback, useEffect, useState } from "react";
import { emitLocalChange, onCloudApplied } from "@/lib/cloud-events";

const PREFIX = "firecave.settings.";

function read<T extends string | boolean>(key: string, initial: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return initial;
    return (typeof initial === "boolean" ? raw === "true" : raw) as T;
  } catch {
    return initial;
  }
}

/**
 * View-only preference kept in this browser's localStorage. Used by the opencode-style placeholder sections
 * (notifications, timeline, fonts…) so their controls remember what was picked; nothing else reads these values yet.
 * Synced by cloud sync (lib/cloud.ts): changes are announced, and values are re-read when the cloud writes new ones.
 */
export function useLocalSetting(key: string, initial: boolean): [boolean, (v: boolean) => void];
export function useLocalSetting(key: string, initial: string): [string, (v: string) => void];
export function useLocalSetting<T extends string | boolean>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => read(key, initial));
  useEffect(() => onCloudApplied(() => setValue(read(key, initial))), [key, initial]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(PREFIX + key, String(v));
      } catch {
        /* storage unavailable: keep it for this session only */
      }
      emitLocalChange();
    },
    [key],
  );
  return [value, set];
}
