"use client";

import { useRouter } from "next/navigation";

import { InspirationCalendarPage } from "@/features/music-world/pages/InspirationCalendarPage";

export function MusicCalendarRoute() {
  const router = useRouter();

  return (
    <div className="music-world-root">
      <InspirationCalendarPage onBack={() => router.push("/music")} />
    </div>
  );
}
