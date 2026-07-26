"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

import { CollectionPage } from "@/features/music-world/pages/CollectionPage";
import { musicAssets } from "@/features/music-world/data/musicAssets";
import { useMusicWorldFavorites } from "@/features/music-world/hooks/useMusicWorldFavorites";

import { islandRouteData, type IslandRouteId } from "../../route-data";

const SweetIslandWorld = dynamic(
  () => import("@/features/music-world/pages/IslandWorld").then((module) => module.IslandWorld),
  {
    ssr: false,
    loading: () => <div className="music-island-loading">音屿生成中…</div>,
  },
);

export function IslandRouteClient({ id }: { id: IslandRouteId }) {
  const router = useRouter();
  const island = islandRouteData[id];
  const {
    importedAssets,
    recordIslandVisit,
    storageReady,
  } = useMusicWorldFavorites();
  const assets = [...importedAssets, ...musicAssets]
    .filter((asset, index, all) =>
      all.findIndex((candidate) => candidate.id === asset.id) === index
    )
    .filter((asset) =>
    asset.categories.includes(island.title),
  );

  useEffect(() => {
    if (storageReady) recordIslandVisit(id);
  }, [id, recordIslandVisit, storageReady]);

  if (id === "sweet") {
    return (
      <div className="music-world-root">
        <SweetIslandWorld
          assets={assets}
          onBack={() => router.push("/music")}
        />
      </div>
    );
  }

  return (
    <div
      className="music-world-root music-island-fallback"
      style={{ "--island-accent": island.color } as React.CSSProperties}
    >
      <header>
        <button type="button" onClick={() => router.push("/music")}>← 返回书架</button>
        <span>YINBO MUSIC ISLAND</span>
        <h1>{island.title}音屿</h1>
        <p>{island.description}</p>
      </header>
      <section className="music-island-fallback__collection">
        {assets.length > 0 ? (
          <CollectionPage assets={assets} />
        ) : (
          <div className="music-island-empty">
            <strong>岛屿场景正在生长</strong>
            <p>你收藏的 {island.title} 音乐会在这里出现。</p>
          </div>
        )}
      </section>
    </div>
  );
}
