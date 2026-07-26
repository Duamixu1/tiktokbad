"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  type PhotoSource,
  type RecommendationItem,
  type RecommendationResponse,
  requestRecommendations,
} from "@/lib/recommendations";
import { recommendationToMusicAsset } from "@/features/music-world/adapters/from-recommendation";
import { useMusicWorldFavorites } from "@/features/music-world/hooks/useMusicWorldFavorites";
import sourceCatalog from "@/media/catalog-source.json";

type Screen =
  | "feed"
  | "profile"
  | "functions"
  | "library"
  | "music"
  | "create"
  | "review"
  | "success"
  | "published-work";

type MusicTab = "推荐" | "热门" | "收藏" | "音爆馆";
type PickerMode = "grid" | "loading" | "results" | "error";

type DemoWork = {
  id: string;
  author: string;
  caption: string;
  video: string;
  poster: string;
  music: MusicItem;
};

type MusicItem = {
  id: string;
  title: string;
  artist: string;
  duration: string;
  match: number;
  reason: string;
  palette: string;
  previewUrl?: string;
  coverUrl?: string;
  workId?: string;
  matchedSampleId?: string;
};

type DemoState = {
  likeWorkIds: string[];
  favoriteWorkIds: string[];
  libraryWorkIds: string[];
  libraryDefaultVersion: number;
  selectedMusicId: string | null;
  isPublished: boolean;
};

type RuntimeCatalog = {
  works: Array<{
    workId: string;
    author: string;
    caption: string;
    video: { url: string; durationSeconds: number };
    cover: { url: string };
    music: {
      id: string;
      title: string;
      artist: string;
      durationSeconds: number;
      previewUrl: string;
    };
  }>;
};

type SelectedPhoto = {
  blob: Blob;
  previewUrl: string;
  source: PhotoSource;
  label: string;
  revokeOnReplace: boolean;
};

type PublishedWork = {
  id: string;
  posterUrl: string;
  videoUrl: string;
  title: string;
  description: string;
  musicTitle: string;
  musicArtist: string;
  createdAt: number;
};

const STORAGE_KEY = "douyin-music-assistant-demo:v2";
const LIBRARY_DEFAULT_VERSION = 1;
const INITIAL_FEED_VIDEO_COUNT = 2;
const PALETTES = [
  "sunset", "orange", "rain", "dusk", "blue",
  "rose", "green", "coffee", "cloud", "film",
] as const;
const PRESET_PHOTOS = [
  { id: "photo-01", src: "/media/presets/photo-1.jpg", label: "阳光人像" },
  { id: "photo-02", src: "/media/presets/photo-2.jpg", label: "毕业人像" },
  { id: "photo-03", src: "/media/presets/photo-3.jpg", label: "园林人像" },
] as const;

const EmbeddedMusicWorld = dynamic(
  () => import("@/features/music-world/pages/MusicLibrary").then(
    (module) => module.MusicLibrary,
  ),
  {
    ssr: false,
    loading: () => <div className="embedded-music-loading">正在打开音乐世界…</div>,
  },
);

function emptyLibraryRecommendation(): RecommendationResponse {
  return {
    requestId: "empty-library",
    queryAnalysis: {
      summary: "音爆馆还没有收藏作品，先收藏图文后再进行视觉匹配。",
    },
    lowConfidence: true,
    totalLibraryWorks: 0,
    returnedCount: 0,
    items: [],
  };
}

function durationLabel(durationSeconds: number) {
  const seconds = Math.max(0, Math.round(durationSeconds));
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}

function fallbackWorks(): DemoWork[] {
  return sourceCatalog.works.map(({ number, author, caption }, index) => {
    const padded = String(number).padStart(3, "0");
    const workId = `work-${padded}`;
    const poster = `/media/catalog/${workId}/poster.jpg`;
    return {
      id: workId,
      author: `@${author}`,
      caption,
      video: `/media/catalog/${workId}/video.mp4`,
      poster,
      music: {
        id: `music-${padded}`,
        title: `${author}的原声`,
        artist: author,
        duration: "--:--",
        match: 0,
        reason: "来自收藏作品的原声音轨",
        palette: PALETTES[index % PALETTES.length],
        previewUrl: `/media/catalog/${workId}/audio.m4a`,
        coverUrl: poster,
        workId,
      },
    };
  });
}

function worksFromCatalog(catalog: RuntimeCatalog): DemoWork[] {
  return catalog.works.map((work, index) => ({
    id: work.workId,
    author: work.author,
    caption: work.caption,
    video: work.video.url,
    poster: work.cover.url,
    music: {
      id: work.music.id,
      title: work.music.title,
      artist: work.music.artist,
      duration: durationLabel(work.music.durationSeconds),
      match: 0,
      reason: "来自收藏作品的原声音轨",
      palette: PALETTES[index % PALETTES.length],
      previewUrl: work.music.previewUrl,
      coverUrl: work.cover.url,
      workId: work.workId,
    },
  }));
}

const initialWorks = fallbackWorks();

const platformMusicItems: MusicItem[] = [
  {
    id: "music-01",
    title: "晚风收藏家",
    artist: "Lumi",
    duration: "02:46",
    match: 98,
    reason: "柔和光线与松弛叙事高度契合",
    palette: "sunset",
  },
  {
    id: "music-02",
    title: "橘子海",
    artist: "Mellow",
    duration: "03:12",
    match: 95,
    reason: "暖色画面适合轻盈的城市氛围",
    palette: "orange",
  },
  {
    id: "music-03",
    title: "雨后散步",
    artist: "Rin",
    duration: "02:18",
    match: 93,
    reason: "细腻节奏贴合画面切换速度",
    palette: "rain",
  },
  {
    id: "music-04",
    title: "日落航线",
    artist: "Noon",
    duration: "03:26",
    match: 91,
    reason: "有空间感的旋律强化故事感",
    palette: "dusk",
  },
  {
    id: "music-05",
    title: "Blue Letter",
    artist: "Soho",
    duration: "02:57",
    match: 89,
    reason: "清透音色呼应安静的视觉气质",
    palette: "blue",
  },
  {
    id: "music-06",
    title: "慢慢喜欢你",
    artist: "Yolo",
    duration: "03:05",
    match: 87,
    reason: "温柔人声适合生活记录主题",
    palette: "rose",
  },
  {
    id: "music-07",
    title: "山野来信",
    artist: "Field",
    duration: "02:39",
    match: 85,
    reason: "自然音色提升画面的呼吸感",
    palette: "green",
  },
  {
    id: "music-08",
    title: "零点咖啡",
    artist: "Mori",
    duration: "02:23",
    match: 82,
    reason: "轻拍节奏带来日常电影感",
    palette: "coffee",
  },
  {
    id: "music-09",
    title: "云端漫游",
    artist: "Aki",
    duration: "03:42",
    match: 80,
    reason: "舒展旋律适合慢节奏图文",
    palette: "cloud",
  },
  {
    id: "music-10",
    title: "旧相册",
    artist: "North",
    duration: "02:52",
    match: 78,
    reason: "颗粒感音色补足怀旧氛围",
    palette: "film",
  },
];

const initialState: DemoState = {
  likeWorkIds: [],
  favoriteWorkIds: [],
  libraryWorkIds: initialWorks.map((work) => work.id),
  libraryDefaultVersion: LIBRARY_DEFAULT_VERSION,
  selectedMusicId: null,
  isPublished: false,
};

function Icon({ children }: { children: React.ReactNode }) {
  return <span className="ui-icon" aria-hidden="true">{children}</span>;
}

function FeedActionIcon({
  name,
}: {
  name: "like" | "comment" | "favorite" | "music" | "share";
}) {
  if (name === "like" || name === "comment" || name === "favorite" || name === "share") {
    return (
      <span
        className={`ui-icon feed-action-icon feed-action-icon-image feed-action-icon-${name}`}
        aria-hidden="true"
      />
    );
  }

  return (
    <span className="ui-icon feed-action-icon" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="38" height="38">
        {name === "music" && (
          <>
            <path d="M15 8v20.5M15 10l16-3v18.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.2" />
            <ellipse cx="10.5" cy="29.5" rx="5.5" ry="4.2" fill="currentColor" />
            <ellipse cx="26.5" cy="26.5" rx="5.5" ry="4.2" fill="currentColor" />
          </>
        )}
      </svg>
    </span>
  );
}

function Vinyl({
  item,
  large = false,
  playing = false,
}: {
  item: MusicItem;
  large?: boolean;
  playing?: boolean;
}) {
  const assetKey = item.workId ?? item.id;
  const number = Number(assetKey.match(/(\d+)$/)?.[1] ?? 1);
  const vinylNumber = Math.min(43, Math.max(1, number));
  const vinylUrl = `/media/vinyl/work-${String(vinylNumber).padStart(3, "0")}.webp`;
  return (
    <span
      className={`vinyl ${large ? "vinyl-large" : ""} ${playing ? "is-playing" : ""}`}
      aria-hidden="true"
    >
      <img src={vinylUrl} alt="" />
    </span>
  );
}

function BackHeader({
  title,
  onBack,
  dark = false,
}: {
  title: string;
  onBack: () => void;
  dark?: boolean;
}) {
  return (
    <header className={`sub-header ${dark ? "sub-header-dark" : ""}`}>
      <button type="button" className="icon-button" onClick={onBack} aria-label="返回">
        <Icon>‹</Icon>
      </button>
      <h1>{title}</h1>
      <span className="header-spacer" />
    </header>
  );
}

function BottomNav({
  active,
  onNavigate,
}: {
  active: "home" | "profile";
  onNavigate: (screen: Screen) => void;
}) {
  return (
    <nav className="bottom-nav" aria-label="主导航">
      <button
        type="button"
        className={active === "home" ? "active" : ""}
        onClick={() => onNavigate("feed")}
      >
        <Icon>⌂</Icon>
        <span>首页</span>
      </button>
      <button type="button" onClick={() => onNavigate("create")}>
        <span className="create-nav-button">＋</span>
        <span className="sr-only">发布作品</span>
      </button>
      <button
        type="button"
        className={active === "profile" ? "active" : ""}
        onClick={() => onNavigate("profile")}
      >
        <Icon>◉</Icon>
        <span>我的</span>
      </button>
    </nav>
  );
}

function FeedScreen({
  works,
  state,
  onLike,
  onFavorite,
  onCollect,
  onNavigate,
  showToast,
}: {
  works: DemoWork[];
  state: DemoState;
  onLike: (workId: string) => void;
  onFavorite: (workId: string) => void;
  onCollect: (workId: string) => void;
  onNavigate: (screen: Screen) => void;
  showToast: (message: string) => void;
}) {
  const feedRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef(new Map<string, HTMLVideoElement>());
  const [activeIndex, setActiveIndex] = useState(0);
  const [readyInitialVideoIds, setReadyInitialVideoIds] = useState<string[]>([]);
  const initialVideosReady = works
    .slice(0, INITIAL_FEED_VIDEO_COUNT)
    .every((work) => readyInitialVideoIds.includes(work.id));
  const [manuallyPausedWorkId, setManuallyPausedWorkId] = useState<string | null>(null);

  useEffect(() => {
    const root = feedRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
        if (!visible) return;
        const index = Number((visible.target as HTMLElement).dataset.index);
        if (Number.isInteger(index)) {
          const activeWorkId = (visible.target as HTMLElement).dataset.workId;
          setActiveIndex(index);
          setManuallyPausedWorkId((current) => (
            current && current !== activeWorkId ? null : current
          ));
        }
      },
      { root, threshold: [0.55, 0.72, 0.9] },
    );
    root.querySelectorAll<HTMLElement>(".feed-item").forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [works.length]);

  useEffect(() => {
    videoRefs.current.forEach((video, workId) => {
      const active = workId === works[activeIndex]?.id;
      if (!active || manuallyPausedWorkId === workId) {
        video.pause();
        if (!active) video.muted = true;
        return;
      }
      video.muted = false;
      void video.play().catch(() => undefined);
    });
  }, [activeIndex, manuallyPausedWorkId, works]);

  return (
    <section className="screen feed-screen">
      <header className="feed-header">
        <span className="title-logo" role="img" aria-label="音爆 IN BOOM" />
        <nav aria-label="内容频道">
          <span>关注</span>
          <strong>推荐</strong>
          <span>图文</span>
        </nav>
        <button type="button" className="search-button" aria-label="搜索" onClick={() => showToast("搜索为演示占位")}>
          ⌕
        </button>
      </header>

      <div className="feed-scroll" ref={feedRef}>
        {works.map((work, index) => {
          const isLiked = (state.likeWorkIds ?? []).includes(work.id);
          const isFavorited = state.favoriteWorkIds.includes(work.id);
          const isCollected = state.libraryWorkIds.includes(work.id);
          const shouldMountVideo =
            index < INITIAL_FEED_VIDEO_COUNT ||
            (initialVideosReady && Math.abs(index - activeIndex) <= 1);
          return (
            <article className="feed-item" data-index={index} data-work-id={work.id} key={work.id}>
              <div className="feed-media">
                {shouldMountVideo ? (
                  <video
                    ref={(video) => {
                      if (video) videoRefs.current.set(work.id, video);
                      else videoRefs.current.delete(work.id);
                    }}
                    className="feed-video"
                    src={work.video}
                    poster={work.poster}
                    autoPlay={index === activeIndex}
                    loop
                    playsInline
                    preload={index === activeIndex ? "auto" : "metadata"}
                    onLoadedMetadata={() => {
                      if (index >= INITIAL_FEED_VIDEO_COUNT) return;
                      setReadyInitialVideoIds((current) =>
                        current.includes(work.id) ? current : [...current, work.id]
                      );
                    }}
                    aria-label={`${work.author} 的作品`}
                  />
                ) : (
                  <img className="feed-poster" src={work.poster} alt="" />
                )}
                {index === activeIndex && (
                  <button
                    type="button"
                    className={`feed-play-toggle${manuallyPausedWorkId === work.id ? " paused" : ""}`}
                    onClick={() => {
                      setManuallyPausedWorkId((current) => current === work.id ? null : work.id);
                    }}
                    aria-label={manuallyPausedWorkId === work.id ? "继续播放视频" : "暂停视频"}
                  >
                    {manuallyPausedWorkId === work.id && <span className="feed-paused-icon" aria-hidden="true" />}
                  </button>
                )}
              </div>
              <div className="feed-shade" />
              <aside className="action-rail" aria-label="作品操作">
                <button type="button" onClick={() => showToast(`已关注${work.author}`)}>
                  <span className="avatar">{Array.from(work.author.replace("@", ""))[0]}</span>
                  <small>＋</small>
                </button>
                <button
                  type="button"
                  className={isLiked ? "liked" : ""}
                  onClick={() => onLike(work.id)}
                  aria-label={isLiked ? "取消点赞" : "点赞"}
                >
                  <FeedActionIcon name="like" />
                  <span>{`${2 + (index % 8)}.${index % 10}万`}</span>
                </button>
                <button type="button" onClick={() => showToast("评论功能为演示占位")}>
                  <FeedActionIcon name="comment" />
                  <span>{286 + index * 17}</span>
                </button>
                <button
                  type="button"
                  className={isFavorited ? "favorited" : ""}
                  onClick={() => onFavorite(work.id)}
                  aria-label={isFavorited ? "取消收藏作品" : "收藏作品"}
                >
                  <FeedActionIcon name="favorite" />
                  <span>{isFavorited ? "已收藏" : "收藏"}</span>
                </button>
                <button
                  type="button"
                  className={`music-save-button ${isCollected ? "collected" : ""}`}
                  onClick={() => onCollect(work.id)}
                  aria-label={isCollected ? "取消收藏到音爆馆" : "收藏到音爆馆"}
                >
                  <FeedActionIcon name="music" />
                  <span>{isCollected ? "已入馆" : "音爆馆"}</span>
                </button>
                <button type="button" onClick={() => showToast("已生成分享链接")}>
                  <FeedActionIcon name="share" />
                  <span>分享</span>
                </button>
              </aside>
              <div className="feed-copy">
                <strong>{work.author}</strong>
                <p>{work.caption}</p>
                <div className="music-ticker">
                  <span>♪</span>
                  <span>{work.music.title} · {work.music.artist}</span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <BottomNav active="home" onNavigate={onNavigate} />
    </section>
  );
}

const profileShortcutItems = [
  { key: "orders", label: "我的订单" },
  { key: "history", label: "观看历史" },
  { key: "wallet", label: "我的钱包" },
  { key: "frequent", label: "常访问的人" },
  { key: "all-functions", label: "全部功能" },
] as const;

function ProfileScreen({
  publishedWorks,
  onNavigate,
  onOpenWork,
}: {
  publishedWorks: PublishedWork[];
  onNavigate: (screen: Screen) => void;
  onOpenWork: (workId: string) => void;
}) {
  return (
    <section className="screen light-screen profile-screen">
      <div className="profile-scroll">
        <div className="profile-hero">
          <div className="profile-top-row">
            <button type="button" className="profile-top-pill">
              <span aria-hidden="true">♙＋</span>添加好友
            </button>
            <div className="profile-top-actions">
              <button type="button" className="profile-top-pill">
                <span aria-hidden="true">♙</span>新访客 1
              </button>
              <button type="button" className="profile-circle-action" aria-label="搜索">⌕</button>
              <button type="button" className="profile-circle-action" aria-label="菜单">☰</button>
            </div>
          </div>
          <div className="profile-identity">
            <div className="profile-avatar" role="img" aria-label="Stray 的头像">
              <span aria-hidden="true">＋</span>
            </div>
            <div className="profile-identity-copy">
              <h1>Stray.<small aria-hidden="true">▼</small></h1>
              <p>抖音号：dybjc3g604a0 <span aria-hidden="true">⌘</span></p>
              <button type="button">创建 AI 形象 <span aria-hidden="true">›</span></button>
            </div>
          </div>
        </div>

        <div className="profile-card">
          <div className="profile-stats">
            <span><strong>0</strong><small>获赞</small></span>
            <span><strong>2</strong><small>互关</small></span>
            <span><strong>31</strong><small>关注</small></span>
            <span><strong>2</strong><small>粉丝</small></span>
            <button type="button">编辑主页</button>
          </div>
          <p className="profile-bio">点击添加介绍，让大家认识你… <span aria-hidden="true">⌕</span></p>
          <div className="profile-tags">
            <span>女 · 23 岁</span>
            <span>＋ 添加所在地等标签</span>
          </div>
          <div className="profile-shortcuts">
            {profileShortcutItems.map((item) => (
              <button
                type="button"
                key={item.key}
                onClick={item.key === "all-functions" ? () => onNavigate("functions") : undefined}
              >
                <span
                  className={`profile-shortcut-icon profile-shortcut-icon-${item.key}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <nav className="profile-tabs" aria-label="个人作品分类">
            <strong>作品</strong><span>日常</span><span>评价</span><span>收藏</span><span>喜欢</span>
          </nav>
          <div className="private-work-card">
            <div className="private-work-cover"><span aria-hidden="true">▣</span></div>
            <strong>私密作品</strong>
            <span>{publishedWorks.length}　›</span>
          </div>
          {publishedWorks.length > 0 ? (
            <div className="published-work-grid" aria-label="我的发布作品">
              {publishedWorks.map((work) => (
                <button type="button" key={work.id} onClick={() => onOpenWork(work.id)}>
                  <img src={work.posterUrl} alt={`使用${work.musicTitle}发布的作品`} />
                  <span aria-hidden="true">▶</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="profile-discovery">
              <div className="profile-discovery-mark"><span>凤歌别睡了</span><span>家被偷了！</span></div>
              <i aria-hidden="true" />
              <strong>发布你的第一条作品</strong>
              <small>照片与音爆馆原声将合成为视频</small>
              <button type="button" onClick={() => onNavigate("create")}>
                <span aria-hidden="true">◉</span> 去发布
              </button>
            </div>
          )}
        </div>
      </div>

      <BottomNav active="profile" onNavigate={onNavigate} />
    </section>
  );
}

const functionItems = [
  { key: "orders", label: "我的订单" },
  { key: "history", label: "观看历史" },
  { key: "wallet", label: "我的钱包" },
  { key: "frequent", label: "常访问的人" },
  { key: "member", label: "我的会员" },
  { key: "mini-program", label: "我的小程序" },
  { key: "interaction", label: "我的互动" },
  { key: "group-chat", label: "我的群聊" },
] as const;

function FunctionsScreen({ onNavigate }: { onNavigate: (screen: Screen) => void }) {
  return (
    <section className="screen light-screen functions-screen">
      <header className="functions-header">
        <button type="button" className="icon-button" onClick={() => onNavigate("profile")} aria-label="返回">
          <Icon>‹</Icon>
        </button>
        <nav aria-label="功能分类">
          <strong>我的功能</strong>
          <span>服务插件</span>
        </nav>
        <span />
      </header>
      <div className="functions-content">
        <div className="section-label"><span>主页展示</span><small>管理</small></div>
        <div className="function-grid">
          {functionItems.slice(0, 4).map((item) => (
            <button type="button" key={item.key}>
              <span className={`profile-shortcut-icon profile-shortcut-icon-${item.key}`} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <div className="section-label"><span>更多功能</span></div>
        <div className="function-grid">
          {functionItems.slice(4).map((item) => (
            <button type="button" key={item.key}>
              <span className={`profile-shortcut-icon profile-shortcut-icon-${item.key}`} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
          <button type="button" className="library-function" onClick={() => onNavigate("music")}>
            <Icon>♫</Icon><span>音爆馆</span><em>NEW</em>
          </button>
        </div>
      </div>
    </section>
  );
}

function LibraryScreen({
  collectedWorks,
  onNavigate,
}: {
  collectedWorks: DemoWork[];
  onNavigate: (screen: Screen) => void;
}) {
  const count = collectedWorks.length;
  return (
    <section className="screen library-screen">
      <BackHeader title="音爆馆" onBack={() => onNavigate("functions")} dark />
      <div className="library-glow" />
      <div className="library-intro">
        <span className="eyebrow">MY MUSIC LIBRARY</span>
        <h2>把每一次心动<br />收藏成一张唱片</h2>
        <p>音爆馆完整陈列界面将在下一阶段开放</p>
      </div>
      <div className="library-placeholder-card">
        {collectedWorks[0] ? (
          <Vinyl item={collectedWorks[0].music} large />
        ) : (
          <div className="shelf-record"><span className="shelf-center">♫</span></div>
        )}
        <div>
          <strong>{count ? `已收藏 ${count} 篇作品` : "还没有收藏作品"}</strong>
          <p>{count ? "这些原声音轨已经安全入馆" : "去首页点击音符按钮，收藏第一篇作品"}</p>
        </div>
      </div>
      <button type="button" className="ghost-home-button" onClick={() => onNavigate("feed")}>
        {count ? "返回首页继续浏览" : "去首页收藏"}
      </button>
      <button
        type="button"
        className="enter-music-world-button"
        onClick={() => onNavigate("music")}
      >
        进入音乐世界
        <span aria-hidden="true">→</span>
      </button>
      <span className="library-version">音爆馆 · 预览版</span>
    </section>
  );
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.85) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error("照片压缩失败")),
      "image/jpeg",
      quality,
    );
  });
}

async function normalizePhoto(
  source: CanvasImageSource,
  width: number,
  height: number,
  mirror = false,
) {
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法处理照片");
  if (mirror) {
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height);

  let blob = await canvasToJpeg(canvas, 0.85);
  if (blob.size > 2 * 1024 * 1024) blob = await canvasToJpeg(canvas, 0.72);
  return blob;
}

async function normalizePhotoBlob(blob: Blob) {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return normalizePhoto(image, image.naturalWidth, image.naturalHeight);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function CameraScreen({
  onBack,
  onCaptured,
  onPreset,
  selectedPhoto,
  isScanning,
  isMatching,
  onRetake,
  onContinue,
}: {
  onBack: () => void;
  onCaptured: (blob: Blob, source: "camera" | "upload") => void;
  onPreset: (src: string, label: string) => void;
  selectedPhoto: SelectedPhoto | null;
  isScanning: boolean;
  isMatching: boolean;
  onRetake: () => void;
  onContinue: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [status, setStatus] = useState<"starting" | "ready" | "denied" | "error">("starting");
  const [message, setMessage] = useState("正在启动后置摄像头…");

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setStatus("starting");
    setMessage(`正在启动${facingMode === "environment" ? "后置" : "前置"}摄像头…`);
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setMessage("当前浏览器不支持网页摄像头，请使用系统相机");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 1920 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setStatus("ready");
    } catch (error) {
      const denied = error instanceof DOMException &&
        (error.name === "NotAllowedError" || error.name === "SecurityError");
      setStatus(denied ? "denied" : "error");
      setMessage(
        denied
          ? "摄像头权限未开启，请在浏览器网站设置中允许后重试"
          : "无法启动摄像头，请重试或使用系统相机",
      );
    }
  }, [facingMode, stopCamera]);

  useEffect(() => {
    if (selectedPhoto) {
      stopCamera();
      return;
    }
    const timer = window.setTimeout(() => void startCamera(), 0);
    return () => {
      window.clearTimeout(timer);
      stopCamera();
    };
  }, [selectedPhoto, startCamera, stopCamera]);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    try {
      const blob = await normalizePhoto(
        video,
        video.videoWidth,
        video.videoHeight,
        facingMode === "user",
      );
      stopCamera();
      onCaptured(blob, "camera");
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "拍摄失败，请重试");
    }
  };

  const handlePhotoFile = async (
    event: React.ChangeEvent<HTMLInputElement>,
    source: "camera" | "upload",
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const blob = await normalizePhotoBlob(file);
      stopCamera();
      onCaptured(blob, source);
    } catch {
      setStatus("error");
      setMessage("无法读取这张照片，请重新选择");
    } finally {
      event.target.value = "";
    }
  };

  const leave = () => {
    stopCamera();
    onBack();
  };

  return (
    <section className="screen camera-screen">
      {selectedPhoto ? (
        <img className="camera-frozen-photo" src={selectedPhoto.previewUrl} alt={selectedPhoto.label} />
      ) : (
        <video
          ref={videoRef}
          className={facingMode === "user" ? "camera-mirrored" : ""}
          autoPlay
          muted
          playsInline
          aria-label={`${facingMode === "environment" ? "后置" : "前置"}摄像头实时预览`}
        />
      )}
      {!selectedPhoto && (
        <>
          <div className="camera-shade" />
          <header className="camera-header">
            <button type="button" onClick={leave} aria-label="关闭相机">
              <span className="camera-close-icon" aria-hidden="true" />
            </button>
            <span className="camera-music-pill"><b aria-hidden="true">♫</b>选择音乐</span>
            <span />
          </header>
          <aside className="camera-tool-rail" aria-label="相机工具（演示）">
            <button
              type="button"
              disabled={status === "starting"}
              onClick={() => setFacingMode((current) => current === "environment" ? "user" : "environment")}
              aria-label={`切换到${facingMode === "environment" ? "前置" : "后置"}摄像头`}
            >
              <b className="camera-tool-icon camera-tool-flip" aria-hidden="true" />
              <small>翻转</small>
            </button>
            <span><b className="camera-tool-icon camera-tool-flash" aria-hidden="true" /><small>闪光灯</small></span>
            <span><b className="camera-tool-icon camera-tool-settings" aria-hidden="true" /><small>设置</small></span>
            <i />
            <span><b className="camera-tool-icon camera-tool-motion" aria-hidden="true" /><small>动图</small></span>
            <span><b className="camera-tool-icon camera-tool-inspiration" aria-hidden="true" /><small>灵感跟拍</small></span>
            <span><b className="camera-tool-icon camera-tool-countdown" aria-hidden="true" /><small>倒计时</small></span>
            <span><b className="camera-tool-icon camera-tool-beauty" aria-hidden="true" /><small>美颜</small></span>
            <span><b className="camera-tool-icon camera-more-icon" aria-hidden="true" /><small>更多</small></span>
          </aside>
        </>
      )}

      {!selectedPhoto && status !== "ready" && (
        <div className="camera-status" role="status">
          <span>◎</span>
          <p>{message}</p>
          {status !== "starting" && (
            <button type="button" onClick={() => void startCamera()}>重新尝试</button>
          )}
          {status !== "starting" && (
            <button type="button" className="camera-fallback" onClick={() => cameraInputRef.current?.click()}>
              使用系统相机
            </button>
          )}
        </div>
      )}

      {!selectedPhoto && (
        <div className="camera-controls">
          <nav aria-label="拍摄模式">
            <span>分段拍</span><strong>照片</strong><span>视频</span>
          </nav>
          <div>
            <span className="camera-effect">
              <b aria-hidden="true" />
              <small>特效</small>
            </span>
            <button
              type="button"
              className="shutter-button"
              disabled={status !== "ready"}
              onClick={() => void capture()}
              aria-label="拍照"
            >
              <span />
            </button>
            <button type="button" className="camera-album-button" onClick={() => setGalleryOpen(true)}>
              <span aria-hidden="true" />
              相册
            </button>
          </div>
          <footer aria-hidden="true">
            <span>文字</span><span>AI创作</span><strong>相机</strong><span>创作灵感</span><span>开直播</span>
          </footer>
        </div>
      )}

      {selectedPhoto && isScanning && (
        <div className="photo-scanner" role="status">
          <span className="scan-line" />
          <div><strong>AI 匹配中</strong></div>
        </div>
      )}

      {selectedPhoto && !isScanning && !isMatching && (
        <div className="frozen-photo-actions">
          <button type="button" onClick={onRetake}>重新拍摄</button>
          <button type="button" onClick={onContinue}>继续匹配音乐</button>
        </div>
      )}

      {galleryOpen && !selectedPhoto && (
        <div className="camera-gallery-backdrop" onClick={() => setGalleryOpen(false)}>
          <section className="camera-gallery" onClick={(event) => event.stopPropagation()}>
            <header><strong>选择照片</strong><button type="button" onClick={() => setGalleryOpen(false)}>×</button></header>
            <div>
              {PRESET_PHOTOS.map((preset) => (
                <button
                  type="button"
                  key={preset.id}
                  onClick={() => {
                    setGalleryOpen(false);
                    onPreset(preset.src, preset.label);
                  }}
                >
                  <img src={preset.src} alt={preset.label} />
                </button>
              ))}
            </div>
            <button type="button" className="system-camera-choice" onClick={() => albumInputRef.current?.click()}>
              从手机相册选择
            </button>
          </section>
        </div>
      )}
      <input
        ref={cameraInputRef}
        className="sr-only"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(event) => void handlePhotoFile(event, "camera")}
      />
      <input
        ref={albumInputRef}
        className="sr-only"
        type="file"
        accept="image/*"
        onChange={(event) => void handlePhotoFile(event, "upload")}
      />
    </section>
  );
}

function ReviewScreen({
  selectedMusic,
  selectedPhoto,
  title,
  description,
  onTitleChange,
  onDescriptionChange,
  onOpenPicker,
  onRetake,
  onBack,
  onPublish,
}: {
  selectedMusic: MusicItem | null;
  selectedPhoto: SelectedPhoto;
  title: string;
  description: string;
  onTitleChange: (title: string) => void;
  onDescriptionChange: (description: string) => void;
  onOpenPicker: () => void;
  onRetake: () => void;
  onBack: () => void;
  onPublish: () => void;
}) {
  const canPublish = Boolean(selectedMusic?.workId && title.trim());
  return (
    <section className="screen light-screen review-screen">
      <header className="review-header">
        <button type="button" onClick={onBack} aria-label="返回">‹</button>
        <strong>发布作品</strong>
        <span>预览</span>
      </header>
      <div className="review-scroll">
        <div className="review-photo">
          <img src={selectedPhoto.previewUrl} alt={selectedPhoto.label} />
          <span>AI 编辑封面</span>
        </div>
        <div className="review-thumbnails" aria-label="作品照片">
          <span><img src={selectedPhoto.previewUrl} alt="" /></span>
          <button type="button" onClick={onRetake} aria-label="重新选择照片">＋</button>
        </div>
        <label className="review-title-field">
          <span className="sr-only">作品标题</span>
          <input
            value={title}
            maxLength={30}
            placeholder="添加标题"
            onChange={(event) => onTitleChange(event.target.value)}
          />
          <small>{title.length}/30</small>
        </label>
        <label className="review-description-field">
          <span className="sr-only">作品描述</span>
          <textarea
            value={description}
            maxLength={200}
            placeholder="添加作品描述..."
            onChange={(event) => onDescriptionChange(event.target.value)}
          />
          <small>{description.length}/200</small>
        </label>
        <div className="review-topic-actions">
          <button type="button"># 话题</button>
          <button type="button">@ 朋友</button>
        </div>
        <div className="review-topic-suggestions" aria-label="推荐话题">
          <span>#生活碎片</span>
          <span>#记录此刻</span>
          <span>#日常分享</span>
        </div>
        <button type="button" className="review-option-row">
          <span aria-hidden="true">⌖</span>
          <strong>选择地点</strong>
          <i aria-hidden="true">›</i>
        </button>
        <button type="button" className="review-option-row">
          <span aria-hidden="true">⌘</span>
          <strong>添加标签</strong>
          <i aria-hidden="true">›</i>
        </button>
        <button type="button" className="review-music" onClick={onOpenPicker}>
          <span>♫</span>
          <div>
            <strong>{selectedMusic?.title ?? "尚未选择音乐"}</strong>
            <small>{selectedMusic ? `${selectedMusic.artist} · ${selectedMusic.duration}` : "请返回匹配音乐"}</small>
          </div>
          <i>更换</i>
        </button>
      </div>
      <div className="review-publish-bar">
        <button type="button" className="review-share-button">
          <FeedActionIcon name="share" />
          分享
        </button>
        <button type="button" className="review-visibility-button"><span>◉</span>公开可见</button>
        <button type="button" className="review-publish-button" onClick={onPublish} disabled={!canPublish}>
          <span>↑</span>发作品
        </button>
        {!title.trim() && <small>填写标题后即可发布</small>}
        {title.trim() && !selectedMusic?.workId && <small>请选择一首带真实原声的音爆馆音乐</small>}
      </div>
    </section>
  );
}

function MusicPicker({
  selectedMusicId,
  selectedPhoto,
  libraryItems,
  autoRecommendKey,
  showAiRecommendation,
  onClose,
  onConfirm,
  onRetake,
  onPublish,
  onNeedPhoto,
  onRecommendationStarted,
  onRecommendationSettled,
}: {
  selectedMusicId: string | null;
  selectedPhoto: SelectedPhoto | null;
  libraryItems: MusicItem[];
  autoRecommendKey: string | null;
  showAiRecommendation: boolean;
  onClose: () => void;
  onConfirm: (item: MusicItem) => void;
  onRetake: () => void;
  onPublish: (item: MusicItem) => void;
  onNeedPhoto: () => void;
  onRecommendationStarted: () => void;
  onRecommendationSettled: () => void;
}) {
  const [tab, setTab] = useState<MusicTab>("音爆馆");
  const [mode, setMode] = useState<PickerMode>(autoRecommendKey ? "loading" : "grid");
  const [previewId, setPreviewId] = useState<string | null>(selectedMusicId);
  const [focusedResultId, setFocusedResultId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [recommendations, setRecommendations] = useState<RecommendationResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const { isFavorite, toggleFavorite } = useMusicWorldFavorites();
  const audioRef = useRef<HTMLAudioElement>(null);
  const requestController = useRef<AbortController | null>(null);
  const resultCarouselRef = useRef<HTMLDivElement>(null);
  const scrollSelectionTimer = useRef<number | null>(null);
  const previewIdRef = useRef<string | null>(selectedMusicId);
  const libraryWorkIds = useMemo(
    () => libraryItems.flatMap((item) => item.workId ? [item.workId] : []),
    [libraryItems],
  );

  useEffect(() => () => {
    requestController.current?.abort();
    if (scrollSelectionTimer.current) window.clearTimeout(scrollSelectionTimer.current);
  }, []);

  const recommendationMusic = (item: RecommendationItem): MusicItem => ({
    id: item.music.id,
    title: item.music.title,
    artist: item.music.artist,
    duration: `${Math.floor(item.music.durationSeconds / 60).toString().padStart(2, "0")}:${(item.music.durationSeconds % 60).toString().padStart(2, "0")}`,
    match: item.matchScore,
    reason: item.reason,
    palette: "sunset",
    previewUrl: item.music.previewUrl,
    coverUrl: item.coverUrl,
    workId: item.workId,
    matchedSampleId: item.matchedSampleId,
  });

  const resultMusic = recommendations?.items.map(recommendationMusic) ?? [];
  const selectableMusic = [...resultMusic, ...libraryItems, ...platformMusicItems];
  const hasRecommendationResults = mode === "results" && Boolean(recommendations?.items.length);
  const isScanningForRecommendations = mode === "loading" && Boolean(selectedPhoto);

  const playPreview = useCallback((id: string, previewUrl?: string) => {
    const audio = audioRef.current;
    if (!audio) return;
    previewIdRef.current = id;
    setPreviewId(id);
    if (!previewUrl) {
      setIsPlaying(false);
      return;
    }
    if (audio.getAttribute("src") !== previewUrl) {
      audio.src = previewUrl;
      audio.currentTime = 0;
    }
    void audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  }, []);

  const preview = (id: string, toggle = true) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (previewIdRef.current === id && isPlaying) {
      if (toggle) {
        audio.pause();
        setIsPlaying(false);
      }
      return;
    }
    const item = selectableMusic.find((music) => music.id === id);
    playPreview(id, item?.previewUrl);
  };

  const showRecommendations = useCallback((response: RecommendationResponse) => {
    const firstMusic = response.items[0]?.music;
    const firstMusicId = firstMusic?.id ?? null;
    setRecommendations(response);
    setFocusedResultId(firstMusicId);
    setMode("results");
    if (firstMusicId) {
      playPreview(firstMusicId, firstMusic.previewUrl);
    } else {
      previewIdRef.current = null;
      setPreviewId(null);
      setIsPlaying(false);
    }
  }, [playPreview]);

  const runAi = async () => {
    if (!selectedPhoto) {
      onClose();
      onNeedPhoto();
      return;
    }
    if (libraryItems.length === 0) {
      const response = emptyLibraryRecommendation();
      showRecommendations(response);
      onRecommendationSettled();
      return;
    }
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    onRecommendationStarted();
    setMode("loading");
    setErrorMessage("");
    audioRef.current?.pause();
    setIsPlaying(false);
    try {
      const response = await requestRecommendations(
        selectedPhoto.blob,
        selectedPhoto.source,
        libraryWorkIds,
        controller.signal,
      );
      showRecommendations(response);
      onRecommendationSettled();
    } catch (error) {
      if (controller.signal.aborted) return;
      setErrorMessage(error instanceof Error ? error.message : "推荐失败，请稍后重试");
      setMode("error");
      onRecommendationSettled();
    }
  };

  const cancelRecommendations = () => {
    requestController.current?.abort();
    requestController.current = null;
    onRecommendationSettled();
    onClose();
  };

  useEffect(() => {
    if (!autoRecommendKey || !selectedPhoto) return;
    let active = true;
    const controller = new AbortController();
    requestController.current = controller;
    audioRef.current?.pause();

    const request = libraryWorkIds.length === 0
      ? Promise.resolve(emptyLibraryRecommendation())
      : requestRecommendations(
          selectedPhoto.blob,
          selectedPhoto.source,
          libraryWorkIds,
          controller.signal,
        );

    void request
      .then((response) => {
        if (!active) return;
        requestController.current = null;
        showRecommendations(response);
        onRecommendationSettled();
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return;
        requestController.current = null;
        setErrorMessage(error instanceof Error ? error.message : "推荐失败，请稍后重试");
        setMode("error");
        onRecommendationSettled();
      });

    return () => {
      active = false;
      controller.abort();
      if (requestController.current === controller) {
        requestController.current = null;
      }
    };
  }, [autoRecommendKey, libraryWorkIds, onRecommendationSettled, selectedPhoto, showRecommendations]);

  const handleResultScroll = () => {
    const carousel = resultCarouselRef.current;
    if (!carousel) return;
    const carouselCenter = carousel.getBoundingClientRect().left + carousel.clientWidth / 2;
    const cards = Array.from(carousel.querySelectorAll<HTMLElement>("article[data-music-id]"));
    const nearest = cards.reduce<HTMLElement | null>((current, card) => {
      if (!current) return card;
      const cardRect = card.getBoundingClientRect();
      const currentRect = current.getBoundingClientRect();
      const cardDistance = Math.abs(cardRect.left + cardRect.width / 2 - carouselCenter);
      const currentDistance = Math.abs(currentRect.left + currentRect.width / 2 - carouselCenter);
      return cardDistance < currentDistance ? card : current;
    }, null);
    const musicId = nearest?.dataset.musicId;
    if (!musicId) return;

    setFocusedResultId(musicId);
    if (scrollSelectionTimer.current) window.clearTimeout(scrollSelectionTimer.current);
    scrollSelectionTimer.current = window.setTimeout(() => {
      scrollSelectionTimer.current = null;
      preview(musicId, false);
    }, 120);
  };

  const switchTab = (nextTab: MusicTab) => {
    setTab(nextTab);
    setMode("grid");
    setFocusedResultId(null);
    audioRef.current?.pause();
    setIsPlaying(false);
  };

  return (
    <div
      className={`picker-backdrop${hasRecommendationResults ? " has-results" : ""}${isScanningForRecommendations ? " is-scanning" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="选择音乐"
    >
      <audio ref={audioRef} preload="none" onEnded={() => setIsPlaying(false)} />
      <div className={`music-picker${hasRecommendationResults ? " result-picker" : ""}${isScanningForRecommendations ? " scanning-picker" : ""}`}>
        {hasRecommendationResults || isScanningForRecommendations ? (
          <div className="result-top-controls">
            <button
              type="button"
              onClick={isScanningForRecommendations ? cancelRecommendations : onClose}
              aria-label={isScanningForRecommendations ? "取消 AI 匹配" : "关闭音乐选择"}
            >
              ×
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="picker-handle" aria-label="关闭音乐选择" onClick={onClose} />
            <div className="picker-title-row">
              <div><span>为这组图文配乐</span><small>试听后选择你喜欢的音乐</small></div>
              <button type="button" onClick={onClose} aria-label="关闭">×</button>
            </div>
          </>
        )}

        {mode === "grid" && (
          <>
            <div className="music-search">⌕　搜索歌名 / 歌手 / 情绪</div>
            <nav className="music-tabs" aria-label="音乐分类">
              {(["推荐", "热门", "收藏", "音爆馆"] as MusicTab[]).map((item) => (
                <button
                  type="button"
                  key={item}
                  className={tab === item ? "active" : ""}
                  onClick={() => switchTab(item)}
                >
                  {item}
                  {item === "音爆馆" && <em>NEW</em>}
                </button>
              ))}
            </nav>
            {tab === "音爆馆" ? (
              <>
                {showAiRecommendation && (
                  <button type="button" className="ai-recommend-button" onClick={() => void runAi()}>
                    <span className="ai-spark">✦</span>
                    <span>
                      <strong>AI 一键推荐</strong>
                      <small>{selectedPhoto ? `分析：${selectedPhoto.label}` : "请先拍摄或选择一张照片"}</small>
                    </span>
                    <span>›</span>
                  </button>
                )}
                {libraryItems.length > 0 ? (
                  <div className="library-grid">
                  {libraryItems.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={previewId === item.id ? "selected" : ""}
                      onClick={() => preview(item.id)}
                      aria-label={`试听 ${item.title}`}
                    >
                      <Vinyl item={item} playing={previewId === item.id && isPlaying} />
                      <strong>{item.title}</strong>
                      <small>{item.artist}</small>
                      {previewId === item.id && <span className="selected-check">✓</span>}
                    </button>
                  ))}
                  </div>
                ) : (
                  <div className="library-grid-empty">
                    <span>♫</span>
                    <strong>音爆馆还没有收藏</strong>
                    <small>去首页点击音符按钮收藏第一篇作品</small>
                  </div>
                )}
              </>
            ) : (
              <div className="song-list">
                {platformMusicItems.slice(0, 4).map((item, index) => (
                  <button type="button" key={item.id} onClick={() => preview(item.id)}>
                    <span className={`song-cover palette-${item.palette}`}>{index + 1}</span>
                    <span><strong>{item.title}</strong><small>{item.artist} · {item.duration}</small></span>
                    <span>{previewId === item.id && isPlaying ? "Ⅱ" : "▷"}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {mode === "error" && (
          <div className="ai-error" role="alert">
            <span>!</span>
            <h3>这次没有完成推荐</h3>
            <p>{errorMessage}</p>
            <button type="button" onClick={() => void runAi()}>重新分析</button>
            <button type="button" className="error-back-button" onClick={() => setMode("grid")}>返回音爆馆</button>
          </div>
        )}

        {mode === "results" && (
          <div className="ai-results">
            {hasRecommendationResults && recommendations?.lowConfidence && (
              <p className="result-confidence">暂无强相关匹配，以下为相对接近结果</p>
            )}
            {recommendations?.items.length ? (
              <div
                className="result-carousel"
                ref={resultCarouselRef}
                onPointerDown={() => {
                  if (previewIdRef.current) preview(previewIdRef.current, false);
                }}
                onScroll={handleResultScroll}
              >
              {recommendations.items.map((result) => {
                const item = recommendationMusic(result);
                const asset = recommendationToMusicAsset(recommendations, result);
                const savedToMusicWorld = isFavorite(asset.id);
                return (
                <article
                  key={result.workId}
                  data-music-id={item.id}
                  className={`${focusedResultId === item.id ? "focused" : ""}${previewId === item.id ? " selected" : ""}`}
                >
                  <button
                    type="button"
                    className="result-card-button"
                    onClick={(event) => {
                      event.currentTarget.closest("article")?.scrollIntoView({
                        behavior: "smooth",
                        block: "nearest",
                        inline: "center",
                      });
                      setFocusedResultId(item.id);
                      preview(item.id);
                    }}
                    aria-label={`${previewId === item.id && isPlaying ? "暂停" : "试听"} ${item.title}，匹配度 ${item.match}%`}
                  >
                    <span className="result-vinyl-wrap">
                      <Vinyl item={item} large playing={previewId === item.id && isPlaying} />
                      <span className="play-badge">{previewId === item.id && isPlaying ? "Ⅱ" : "▶"}</span>
                    </span>
                    <h4>{item.title}</h4>
                    <span className="result-match-row">
                      <span>匹配度</span>
                      <strong>{item.match}%</strong>
                    </span>
                    <span className="match-bar" aria-label={`综合匹配度 ${item.match}%`}>
                      <span style={{ width: `${item.match}%` }} />
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`result-save-button${savedToMusicWorld ? " is-saved" : ""}`}
                    onClick={() => toggleFavorite(asset)}
                    aria-label={savedToMusicWorld ? `取消收藏 ${item.title}` : `收藏 ${item.title} 到音爆馆`}
                  >
                    <span aria-hidden="true">{savedToMusicWorld ? "♥" : "♡"}</span>
                    {savedToMusicWorld ? "已收藏" : "收藏"}
                  </button>
                </article>
                );
              })}
              </div>
            ) : (
              <div className="empty-recommendations">
                <span>♫</span>
                <h4>音爆馆还没有收藏作品</h4>
                <p>先收藏图文作品，再回来进行视觉匹配。</p>
              </div>
            )}
          </div>
        )}

        {hasRecommendationResults ? (
          <div className="result-action-bar">
            <button type="button" onClick={onRetake}><span>↻</span>重拍</button>
            <button
              type="button"
              disabled={!previewId}
              onClick={() => {
                const selected = selectableMusic.find((item) => item.id === previewId);
                if (selected) onPublish(selected);
              }}
            >
              <span>✓</span>发布作品
            </button>
          </div>
        ) : mode !== "loading" && mode !== "error" && (
          <div className="picker-confirm-bar">
            <div>
              {previewId ? (
                <>
                  <strong>{selectableMusic.find((item) => item.id === previewId)?.title}</strong>
                  <small>{isPlaying ? "正在试听" : "已选择"}</small>
                </>
              ) : (
                <span>请选择一首音乐</span>
              )}
            </div>
            <button
              type="button"
              disabled={!previewId}
              onClick={() => {
                const selected = selectableMusic.find((item) => item.id === previewId);
                if (selected) onConfirm(selected);
              }}
            >
              使用音乐
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function SuccessScreen({
  selectedMusic,
  poster,
  title,
  onNavigate,
}: {
  selectedMusic: MusicItem | null;
  poster: string;
  title: string;
  onNavigate: (screen: Screen) => void;
}) {
  return (
    <section className="screen success-screen">
      <div className="success-rings"><span /><span /><span /></div>
      <div className="success-check">✓</div>
      <span className="eyebrow">PUBLISHED</span>
      <h1>图文发布成功</h1>
      <p>作品已使用「{selectedMusic?.title ?? "晚风收藏家"}」作为配乐</p>
      <div className="success-card">
        <img src={poster} alt="" />
        <div><strong>{title}</strong><small>刚刚 · 图文作品</small></div>
        <span>♫</span>
      </div>
      <button type="button" className="success-home-button" onClick={() => onNavigate("feed")}>
        回到首页
      </button>
      <button type="button" className="success-profile-button" onClick={() => onNavigate("profile")}>
        查看我的作品
      </button>
      <small className="success-note">音爆 · IN BOOM · Demo 闭环完成</small>
    </section>
  );
}

function PublishedWorkScreen({
  work,
  onBack,
}: {
  work: PublishedWork;
  onBack: () => void;
}) {
  return (
    <section className="screen published-work-screen">
      <BackHeader title="我的作品" onBack={onBack} dark />
      <video
        src={work.videoUrl}
        poster={work.posterUrl}
        controls
        autoPlay
        playsInline
        aria-label={`使用${work.musicTitle}发布的作品`}
      />
      <div className="published-work-copy">
        <strong>{work.title}</strong>
        {work.description && <p>{work.description}</p>}
        <span>♫ {work.musicTitle} · {work.musicArtist}</span>
      </div>
    </section>
  );
}

export default function Home() {
  const [screen, setScreen] = useState<Screen>("feed");
  const [works, setWorks] = useState<DemoWork[]>(initialWorks);
  const [state, setState] = useState<DemoState>(initialState);
  const [selectedMusicOverride, setSelectedMusicOverride] = useState<MusicItem | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<SelectedPhoto | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [autoRecommendKey, setAutoRecommendKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [publishedWorks, setPublishedWorks] = useState<PublishedWork[]>([]);
  const [activePublishedWorkId, setActivePublishedWorkId] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const toastTimer = useRef<number | null>(null);
  const selectedPhotoRef = useRef<SelectedPhoto | null>(null);
  const publishedWorksRef = useRef<PublishedWork[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    let messageTimer: number | undefined;
    void fetch("/media/catalog/catalog.json", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("catalog unavailable");
        return response.json() as Promise<RuntimeCatalog>;
      })
      .then((catalog) => setWorks(worksFromCatalog(catalog)))
      .catch((error) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setToast("媒体尚未生成，请先运行媒体准备");
          messageTimer = window.setTimeout(() => setToast(null), 2600);
        }
      });
    return () => {
      controller.abort();
      if (messageTimer) window.clearTimeout(messageTimer);
    };
  }, []);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const savedState = JSON.parse(saved) as Partial<DemoState>;
          const libraryWorkIds = savedState.libraryDefaultVersion === LIBRARY_DEFAULT_VERSION
            && Array.isArray(savedState.libraryWorkIds)
            ? savedState.libraryWorkIds
            : initialState.libraryWorkIds;
          setState({
            ...initialState,
            ...savedState,
            libraryWorkIds,
            libraryDefaultVersion: LIBRARY_DEFAULT_VERSION,
          });
        }
      } catch {
        // A blocked storage API should not interrupt the demo.
      } finally {
        setStorageReady(true);
      }
    }, 0);

    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state, storageReady]);

  useEffect(() => {
    selectedPhotoRef.current = selectedPhoto;
  }, [selectedPhoto]);

  useEffect(() => {
    publishedWorksRef.current = publishedWorks;
  }, [publishedWorks]);

  useEffect(() => () => {
    const photo = selectedPhotoRef.current;
    if (photo?.revokeOnReplace) URL.revokeObjectURL(photo.previewUrl);
    publishedWorksRef.current.forEach((work) => {
      URL.revokeObjectURL(work.posterUrl);
      URL.revokeObjectURL(work.videoUrl);
    });
  }, []);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1800);
  };

  const navigate = (nextScreen: Screen) => {
    setPickerOpen(false);
    setAutoRecommendKey(null);
    setIsScanning(false);
    if (nextScreen !== "published-work") setActivePublishedWorkId(null);
    if (nextScreen === "create" && screen !== "create") {
      replacePhoto(null);
      setSelectedMusicOverride(null);
      setDraftTitle("");
      setDraftDescription("");
      setState((current) => ({ ...current, selectedMusicId: null }));
    }
    setScreen(nextScreen);
    window.scrollTo(0, 0);
  };

  const replacePhoto = (nextPhoto: SelectedPhoto | null) => {
    setSelectedPhoto((current) => {
      if (current?.revokeOnReplace) URL.revokeObjectURL(current.previewUrl);
      return nextPhoto;
    });
  };

  const nextRecommendationKey = () => (
    globalThis.crypto?.randomUUID?.() ??
    `recommendation-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
  const startRecommendationScan = useCallback(() => setIsScanning(true), []);
  const finishRecommendationScan = useCallback(() => setIsScanning(false), []);

  const beginPhotoFlow = (photo: SelectedPhoto) => {
    replacePhoto(photo);
    setSelectedMusicOverride(null);
    setState((current) => ({ ...current, selectedMusicId: null }));
    setIsScanning(true);
    setScreen("create");
    setAutoRecommendKey(nextRecommendationKey());
    setPickerOpen(true);
  };

  const useCapturedPhoto = (blob: Blob, source: "camera" | "upload") => {
    beginPhotoFlow({
      blob,
      previewUrl: URL.createObjectURL(blob),
      source,
      label: source === "camera" ? "刚刚拍摄的照片" : "从手机相册选择的照片",
      revokeOnReplace: true,
    });
  };

  const selectPresetPhoto = async (src: string, label: string) => {
    try {
      const response = await fetch(src);
      if (!response.ok) throw new Error();
      const blob = await normalizePhotoBlob(await response.blob());
      beginPhotoFlow({
        blob,
        previewUrl: src,
        source: "preset",
        label,
        revokeOnReplace: false,
      });
    } catch {
      showToast("示例照片加载失败，请重试");
    }
  };

  const retryMatching = () => {
    if (!selectedPhoto) return;
    setIsScanning(true);
    setAutoRecommendKey(nextRecommendationKey());
    setPickerOpen(true);
  };

  const retakePhoto = () => {
    setIsScanning(false);
    setPickerOpen(false);
    setAutoRecommendKey(null);
    replacePhoto(null);
    setSelectedMusicOverride(null);
    setState((current) => ({ ...current, selectedMusicId: null }));
    setScreen("create");
  };

  const toggleCollection = (workId: string) => {
    const isCollected = state.libraryWorkIds.includes(workId);
    setState((current) => ({
      ...current,
      libraryWorkIds: isCollected
        ? current.libraryWorkIds.filter((id) => id !== workId)
        : [...current.libraryWorkIds, workId],
    }));
    showToast(isCollected ? "已从音爆馆移除" : "已收藏到音爆馆 ♪");
  };

  const toggleLike = (workId: string) => {
    const isLiked = (state.likeWorkIds ?? []).includes(workId);
    setState((current) => {
      const currentLikeWorkIds = current.likeWorkIds ?? [];
      return {
        ...current,
        likeWorkIds: isLiked
          ? currentLikeWorkIds.filter((id) => id !== workId)
          : [...currentLikeWorkIds, workId],
      };
    });
    showToast(isLiked ? "已取消点赞" : "已点赞");
  };

  const toggleFavorite = (workId: string) => {
    const isFavorited = state.favoriteWorkIds.includes(workId);
    setState((current) => ({
      ...current,
      favoriteWorkIds: isFavorited
        ? current.favoriteWorkIds.filter((id) => id !== workId)
        : [...current.favoriteWorkIds, workId],
    }));
    showToast(isFavorited ? "已取消收藏" : "已收藏作品");
  };

  const confirmMusic = (item: MusicItem) => {
    setSelectedMusicOverride(item);
    setState((current) => ({ ...current, selectedMusicId: item.id }));
    setPickerOpen(false);
    setAutoRecommendKey(null);
    setScreen("review");
    showToast("配乐已添加");
  };

  const createPublishedWork = async (
    item: MusicItem,
    content: { title: string; description: string },
  ) => {
    if (!selectedPhoto || !item.workId || isPublishing) {
      if (!item.workId) showToast("请选择一首带真实原声的音爆馆音乐");
      return;
    }
    const title = content.title.trim();
    const description = content.description.trim();
    if (!title) {
      showToast("请填写作品标题");
      return;
    }
    setIsPublishing(true);
    setSelectedMusicOverride(item);
    setState((current) => ({ ...current, selectedMusicId: item.id }));
    try {
      const form = new FormData();
      form.append("image", selectedPhoto.blob, "photo.jpg");
      form.append("workId", item.workId);
      const response = await fetch("/api/published-works", {
        method: "POST",
        body: form,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as {
          error?: { message?: string };
        };
        throw new Error(body.error?.message || "作品生成失败，请稍后重试");
      }
      const videoBlob = await response.blob();
      if (videoBlob.type !== "video/mp4" || videoBlob.size === 0) {
        throw new Error("生成的视频格式无效，请重试");
      }
      const publishedWork: PublishedWork = {
        id: globalThis.crypto?.randomUUID?.() ?? `published-${Date.now()}`,
        posterUrl: URL.createObjectURL(selectedPhoto.blob),
        videoUrl: URL.createObjectURL(videoBlob),
        title,
        description,
        musicTitle: item.title,
        musicArtist: item.artist,
        createdAt: Date.now(),
      };
      setPublishedWorks((current) => [publishedWork, ...current]);
      setState((current) => ({ ...current, isPublished: true }));
      setPickerOpen(false);
      setAutoRecommendKey(null);
      setScreen("success");
      showToast("作品发布成功");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "作品生成失败，请重试");
    } finally {
      setIsPublishing(false);
    }
  };

  const publish = () => {
    if (selectedMusic) {
      void createPublishedWork(selectedMusic, {
        title: draftTitle,
        description: draftDescription,
      });
    }
  };

  const selectedMusic =
    selectedMusicOverride ??
    works.map((work) => work.music).find((item) => item.id === state.selectedMusicId) ??
    platformMusicItems.find((item) => item.id === state.selectedMusicId) ??
    null;
  const collectedWorks = useMemo(
    () => works.filter((work) => state.libraryWorkIds.includes(work.id)),
    [state.libraryWorkIds, works],
  );
  const libraryItems = useMemo(
    () => collectedWorks.map((work) => work.music),
    [collectedWorks],
  );
  const defaultPoster = selectedPhoto?.previewUrl ?? works[0]?.poster ?? PRESET_PHOTOS[0].src;
  const activePublishedWork = publishedWorks.find((work) => work.id === activePublishedWorkId) ?? null;

  return (
    <main className="app-stage">
      <div className="phone-shell">
        {screen === "feed" && (
          <FeedScreen
            works={works}
            state={state}
            onLike={toggleLike}
            onFavorite={toggleFavorite}
            onCollect={toggleCollection}
            onNavigate={navigate}
            showToast={showToast}
          />
        )}
        {screen === "profile" && (
          <ProfileScreen
            publishedWorks={publishedWorks}
            onNavigate={navigate}
            onOpenWork={(workId) => {
              setActivePublishedWorkId(workId);
              setScreen("published-work");
            }}
          />
        )}
        {screen === "functions" && <FunctionsScreen onNavigate={navigate} />}
        {screen === "library" && (
          <LibraryScreen collectedWorks={collectedWorks} onNavigate={navigate} />
        )}
        {screen === "music" && (
          <EmbeddedMusicWorld onExit={() => navigate("functions")} />
        )}
        {screen === "create" && (
          <CameraScreen
            selectedPhoto={selectedPhoto}
            isScanning={isScanning}
            isMatching={pickerOpen && autoRecommendKey !== null}
            onBack={() => {
              replacePhoto(null);
              navigate("feed");
            }}
            onCaptured={useCapturedPhoto}
            onPreset={(src, label) => void selectPresetPhoto(src, label)}
            onRetake={retakePhoto}
            onContinue={retryMatching}
          />
        )}
        {screen === "review" && selectedPhoto && (
          <ReviewScreen
            selectedMusic={selectedMusic}
            selectedPhoto={selectedPhoto}
            title={draftTitle}
            description={draftDescription}
            onTitleChange={setDraftTitle}
            onDescriptionChange={setDraftDescription}
            onBack={() => setScreen("create")}
            onOpenPicker={() => {
              setAutoRecommendKey(null);
              setPickerOpen(true);
            }}
            onRetake={retakePhoto}
            onPublish={publish}
          />
        )}
        {screen === "success" && (
          <SuccessScreen
            selectedMusic={selectedMusic}
            poster={defaultPoster}
            title={draftTitle.trim()}
            onNavigate={navigate}
          />
        )}
        {screen === "published-work" && activePublishedWork && (
          <PublishedWorkScreen work={activePublishedWork} onBack={() => navigate("profile")} />
        )}
        {pickerOpen && (
          <MusicPicker
            selectedMusicId={state.selectedMusicId}
            selectedPhoto={selectedPhoto}
            libraryItems={libraryItems}
            autoRecommendKey={autoRecommendKey}
            showAiRecommendation={screen !== "review"}
            onClose={() => {
              setIsScanning(false);
              setPickerOpen(false);
              setAutoRecommendKey(null);
            }}
            onConfirm={confirmMusic}
            onRetake={retakePhoto}
            onPublish={confirmMusic}
            onRecommendationStarted={startRecommendationScan}
            onRecommendationSettled={finishRecommendationScan}
            onNeedPhoto={() => {
              showToast("请先拍摄或选择一张照片");
              navigate("create");
            }}
          />
        )}
        {isPublishing && (
          <div className="publishing-overlay" role="status" aria-live="polite">
            <span />
            <strong>正在生成 MP4</strong>
            <small>正在把照片与完整原声合成为作品…</small>
          </div>
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
      <p className="desktop-hint">建议使用手机竖屏浏览 · 可直接扫码或打开链接演示</p>
    </main>
  );
}
