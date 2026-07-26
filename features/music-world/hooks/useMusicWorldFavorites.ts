"use client";

import { useCallback, useEffect, useState } from "react";

import type { MusicAsset } from "../types/music";

export const MUSIC_WORLD_STORAGE_KEY = "inboom:music-world:v1";

export type MusicWorldPersistedState = {
  version: 1;
  favoriteMusicIds: string[];
  importedAssets: MusicAsset[];
  recentIslandIds: string[];
};

const emptyState: MusicWorldPersistedState = {
  version: 1,
  favoriteMusicIds: [],
  importedAssets: [],
  recentIslandIds: [],
};

function readStoredState(): MusicWorldPersistedState {
  if (typeof window === "undefined") return emptyState;

  try {
    const raw = window.localStorage.getItem(MUSIC_WORLD_STORAGE_KEY);
    if (!raw) return emptyState;
    const parsed = JSON.parse(raw) as Partial<MusicWorldPersistedState>;
    if (parsed.version !== 1) return emptyState;

    return {
      version: 1,
      favoriteMusicIds: Array.isArray(parsed.favoriteMusicIds)
        ? parsed.favoriteMusicIds.filter((id): id is string => typeof id === "string")
        : [],
      importedAssets: Array.isArray(parsed.importedAssets)
        ? parsed.importedAssets.filter(
            (asset): asset is MusicAsset =>
              Boolean(asset) &&
              typeof asset === "object" &&
              typeof asset.id === "string" &&
              typeof asset.title === "string",
          )
        : [],
      recentIslandIds: Array.isArray(parsed.recentIslandIds)
        ? parsed.recentIslandIds.filter((id): id is string => typeof id === "string")
        : [],
    };
  } catch {
    return emptyState;
  }
}

function writeStoredState(state: MusicWorldPersistedState) {
  try {
    window.localStorage.setItem(MUSIC_WORLD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage restrictions must not interrupt the demo flow.
  }
}

export function useMusicWorldFavorites() {
  const [state, setState] = useState<MusicWorldPersistedState>(emptyState);
  const [storageReady, setStorageReady] = useState(false);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      setState(readStoredState());
      setStorageReady(true);
    }, 0);
    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    if (storageReady) writeStoredState(state);
  }, [state, storageReady]);

  const isFavorite = useCallback(
    (musicId: string) => state.favoriteMusicIds.includes(musicId),
    [state.favoriteMusicIds],
  );

  const toggleFavorite = useCallback((asset: MusicAsset) => {
    setState((current) => {
      const removing = current.favoriteMusicIds.includes(asset.id);
      return {
        ...current,
        favoriteMusicIds: removing
          ? current.favoriteMusicIds.filter((id) => id !== asset.id)
          : [...current.favoriteMusicIds, asset.id],
        importedAssets: removing
          ? current.importedAssets.filter((item) => item.id !== asset.id)
          : [
              ...current.importedAssets.filter((item) => item.id !== asset.id),
              asset,
            ],
      };
    });
  }, []);

  const recordIslandVisit = useCallback((islandId: string) => {
    setState((current) => ({
      ...current,
      recentIslandIds: [
        islandId,
        ...current.recentIslandIds.filter((id) => id !== islandId),
      ].slice(0, 7),
    }));
  }, []);

  return {
    ...state,
    storageReady,
    isFavorite,
    toggleFavorite,
    recordIslandVisit,
  };
}
