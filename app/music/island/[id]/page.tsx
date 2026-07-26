import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  islandRouteData,
  islandRouteIds,
  isIslandRouteId,
} from "../../route-data";
import { IslandRouteClient } from "./route-client";

type IslandPageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return islandRouteIds.map((id) => ({ id }));
}

export async function generateMetadata({
  params,
}: IslandPageProps): Promise<Metadata> {
  const { id } = await params;
  if (!isIslandRouteId(id)) return {};
  return {
    title: `${islandRouteData[id].title}音屿 · 音爆`,
    description: islandRouteData[id].description,
  };
}

export default async function Page({ params }: IslandPageProps) {
  const { id } = await params;
  if (!isIslandRouteId(id)) notFound();

  return <IslandRouteClient id={id} />;
}
