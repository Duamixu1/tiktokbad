import catalog from "../public/media/catalog/catalog.json" with { type: "json" };

export type MediaCatalogWork = {
  workId: string;
  order: number;
  author: string;
  caption: string;
  video: {
    url: string;
    durationSeconds: number;
  };
  cover: {
    url: string;
  };
  music: {
    id: string;
    title: string;
    artist: string;
    durationSeconds: number;
    previewUrl: string;
  };
};

export type MediaCatalog = {
  version: number;
  works: MediaCatalogWork[];
};

/** 产品运行时统一读取的 43 条媒体目录。 */
export const mediaCatalog = catalog as MediaCatalog;

export function vinylArtworkUrl(workId: string) {
  return `/media/vinyl/${workId}.webp`;
}
