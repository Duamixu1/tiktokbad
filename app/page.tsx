"use client";

import { useEffect, useRef, useState } from "react";

type Screen =
  | "feed"
  | "profile"
  | "functions"
  | "library"
  | "create"
  | "success";

type MusicTab = "推荐" | "热门" | "收藏" | "音乐馆";
type PickerMode = "grid" | "loading" | "results";

type DemoWork = {
  id: string;
  author: string;
  caption: string;
  video: string;
  poster: string;
};

type MusicItem = {
  id: string;
  title: string;
  artist: string;
  duration: string;
  match: number;
  reason: string;
  palette: string;
};

type DemoState = {
  isFavorited: boolean;
  isCollected: boolean;
  selectedMusicId: string | null;
  isPublished: boolean;
};

const STORAGE_KEY = "douyin-music-assistant-demo:v1";
const VIDEO_SRC = "/media/example-web.m4v";
const POSTER_SRC = "/media/example-poster.png";

const work: DemoWork = {
  id: "work-001",
  author: "@光影收集簿",
  caption:
    "把今天的温柔装进相册里。慢下来，听见画面里没有说出口的故事。",
  video: VIDEO_SRC,
  poster: POSTER_SRC,
};

const musicItems: MusicItem[] = [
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
  isFavorited: false,
  isCollected: false,
  selectedMusicId: null,
  isPublished: false,
};

function Icon({ children }: { children: React.ReactNode }) {
  return <span className="ui-icon" aria-hidden="true">{children}</span>;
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
  return (
    <span
      className={`vinyl ${large ? "vinyl-large" : ""} ${playing ? "is-playing" : ""}`}
      aria-hidden="true"
    >
      <span className={`vinyl-label palette-${item.palette}`}>
        <span>♪</span>
      </span>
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
        <span>我</span>
      </button>
    </nav>
  );
}

function FeedScreen({
  state,
  onFavorite,
  onCollect,
  onNavigate,
  showToast,
}: {
  state: DemoState;
  onFavorite: () => void;
  onCollect: () => void;
  onNavigate: (screen: Screen) => void;
  showToast: (message: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);

  const toggleSound = () => {
    if (!videoRef.current) return;
    const nextMuted = !videoRef.current.muted;
    videoRef.current.muted = nextMuted;
    setMuted(nextMuted);
    if (!nextMuted) void videoRef.current.play();
  };

  return (
    <section className="screen feed-screen">
      <video
        ref={videoRef}
        className="feed-video"
        src={work.video}
        poster={work.poster}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        onClick={toggleSound}
        aria-label="固定演示图文作品"
      />
      <div className="feed-shade" />

      <header className="feed-header">
        <span className="demo-pill">音乐小助手 · Demo</span>
        <nav aria-label="内容频道">
          <span>关注</span>
          <strong>推荐</strong>
          <span>图文</span>
        </nav>
        <button type="button" className="search-button" aria-label="搜索" onClick={() => showToast("搜索为演示占位")}>
          ⌕
        </button>
      </header>

      <button type="button" className="sound-chip" onClick={toggleSound}>
        {muted ? "🔇 点击开声音" : "🔊 正在播放"}
      </button>

      <aside className="action-rail" aria-label="作品操作">
        <button type="button" onClick={() => showToast("已关注演示作者")}>
          <span className="avatar">光</span>
          <small>＋</small>
        </button>
        <button type="button" onClick={() => showToast("已点赞")}>
          <Icon>♥</Icon>
          <span>2.8万</span>
        </button>
        <button type="button" onClick={() => showToast("评论功能为演示占位")}>
          <Icon>●</Icon>
          <span>862</span>
        </button>
        <button
          type="button"
          className={state.isFavorited ? "favorited" : ""}
          onClick={onFavorite}
          aria-label={state.isFavorited ? "取消收藏作品" : "收藏作品"}
        >
          <Icon>{state.isFavorited ? "★" : "☆"}</Icon>
          <span>{state.isFavorited ? "已收藏" : "收藏"}</span>
        </button>
        <button
          type="button"
          className={`music-save-button ${state.isCollected ? "collected" : ""}`}
          onClick={onCollect}
          aria-label={state.isCollected ? "取消收藏到音乐馆" : "收藏到音乐馆"}
        >
          <Icon>♫</Icon>
          <span>{state.isCollected ? "已入馆" : "音乐馆"}</span>
        </button>
        <button type="button" onClick={() => showToast("已生成分享链接")}>
          <Icon>↗</Icon>
          <span>分享</span>
        </button>
      </aside>

      <div className="feed-copy">
        <strong>{work.author}</strong>
        <p>{work.caption}</p>
        <div className="music-ticker">
          <span>♪</span>
          <span>晚风收藏家 · Lumi</span>
        </div>
      </div>

      <BottomNav active="home" onNavigate={onNavigate} />
    </section>
  );
}

function ProfileScreen({ onNavigate }: { onNavigate: (screen: Screen) => void }) {
  return (
    <section className="screen light-screen profile-screen">
      <div className="profile-hero">
        <div className="demo-pill dark-pill">音乐小助手 · Demo</div>
        <div className="profile-top-actions">⌕　☰</div>
        <div className="profile-identity">
          <div className="profile-avatar">光</div>
          <div>
            <h1>光影收集簿</h1>
            <p>抖音号：music_demo_2026</p>
          </div>
        </div>
      </div>

      <div className="profile-card">
        <div className="profile-stats">
          <span><strong>509</strong><small>获赞</small></span>
          <span><strong>24</strong><small>互关</small></span>
          <span><strong>231</strong><small>关注</small></span>
          <span><strong>33</strong><small>粉丝</small></span>
          <button type="button">编辑主页</button>
        </div>
        <p className="profile-bio">把喜欢的画面与音乐都收藏起来 ♪</p>
        <div className="profile-shortcuts">
          <button type="button"><Icon>▱</Icon><span>我的订单</span></button>
          <button type="button"><Icon>◷</Icon><span>观看历史</span></button>
          <button type="button"><Icon>▣</Icon><span>我的钱包</span></button>
          <button type="button" onClick={() => onNavigate("functions")}>
            <Icon>⌘</Icon><span>全部功能</span>
          </button>
        </div>
        <div className="profile-tabs">
          <span>作品</span><span>日常</span><strong>收藏</strong><span>喜欢</span>
        </div>
        <div className="profile-placeholder">
          <div className="mini-poster" />
          <div><strong>我的收藏夹</strong><p>用音乐记录每一次心动</p></div>
        </div>
      </div>

      <BottomNav active="profile" onNavigate={onNavigate} />
    </section>
  );
}

const functionItems = [
  ["▱", "我的订单"],
  ["◷", "观看历史"],
  ["▣", "我的钱包"],
  ["♙", "常访问的人"],
  ["♢", "我的会员"],
  ["✳", "我的小程序"],
  ["◌", "我的互动"],
  ["☵", "我的群聊"],
] as const;

function FunctionsScreen({ onNavigate }: { onNavigate: (screen: Screen) => void }) {
  return (
    <section className="screen light-screen">
      <BackHeader title="我的功能" onBack={() => onNavigate("profile")} />
      <div className="functions-content">
        <div className="section-label"><span>主页展示</span><small>管理</small></div>
        <div className="function-grid">
          {functionItems.slice(0, 4).map(([icon, label]) => (
            <button type="button" key={label}><Icon>{icon}</Icon><span>{label}</span></button>
          ))}
        </div>
        <div className="section-label"><span>更多功能</span></div>
        <div className="function-grid">
          {functionItems.slice(4).map(([icon, label]) => (
            <button type="button" key={label}><Icon>{icon}</Icon><span>{label}</span></button>
          ))}
          <button type="button" className="library-function" onClick={() => onNavigate("library")}>
            <Icon>♫</Icon><span>音乐馆</span><em>NEW</em>
          </button>
        </div>
      </div>
    </section>
  );
}

function LibraryScreen({
  collected,
  onNavigate,
}: {
  collected: boolean;
  onNavigate: (screen: Screen) => void;
}) {
  return (
    <section className="screen library-screen">
      <BackHeader title="音乐馆" onBack={() => onNavigate("functions")} dark />
      <div className="library-glow" />
      <div className="library-intro">
        <span className="eyebrow">MY MUSIC LIBRARY</span>
        <h2>把每一次心动<br />收藏成一张唱片</h2>
        <p>音乐馆完整陈列界面将在下一阶段开放</p>
      </div>
      <div className="library-placeholder-card">
        <div className="shelf-record">
          <span className="shelf-center">♫</span>
        </div>
        <div>
          <strong>{collected ? "已收藏 1 篇图文作品" : "还没有收藏作品"}</strong>
          <p>{collected ? "这份音乐记忆已经安全入馆" : "去首页点击音符按钮，收藏第一篇图文"}</p>
        </div>
      </div>
      <button type="button" className="ghost-home-button" onClick={() => onNavigate("feed")}>
        {collected ? "返回首页继续浏览" : "去首页收藏"}
      </button>
      <span className="library-version">音乐馆 · 预览版</span>
    </section>
  );
}

function CreateScreen({
  selectedMusic,
  onNavigate,
  onOpenPicker,
  onPublish,
}: {
  selectedMusic: MusicItem | null;
  onNavigate: (screen: Screen) => void;
  onOpenPicker: () => void;
  onPublish: () => void;
}) {
  return (
    <section className="screen create-screen">
      <BackHeader title="发布图文" onBack={() => onNavigate("feed")} dark />
      <button type="button" className="choose-music-chip" onClick={onOpenPicker}>
        <Icon>♫</Icon>
        <span>{selectedMusic ? selectedMusic.title : "选择音乐"}</span>
        <span>›</span>
      </button>
      <div className="composer-preview">
        <img src={POSTER_SRC} alt="模拟已上传的图文封面" />
        <span>1 / 3</span>
      </div>
      <div className="composer-thumbs" aria-label="模拟已上传图片">
        <span className="thumb thumb-active" />
        <span className="thumb thumb-two" />
        <span className="thumb thumb-three" />
      </div>
      <div className="publish-copy">
        <strong>记录这一刻...</strong>
        <p>#生活碎片　#氛围感　#音乐小助手</p>
      </div>
      <div className="publish-actions">
        <button type="button" className="draft-button">存草稿</button>
        <button type="button" className="publish-button" onClick={onPublish}>
          发布图文
        </button>
      </div>
    </section>
  );
}

function MusicPicker({
  selectedMusicId,
  onClose,
  onConfirm,
}: {
  selectedMusicId: string | null;
  onClose: () => void;
  onConfirm: (id: string) => void;
}) {
  const [tab, setTab] = useState<MusicTab>("音乐馆");
  const [mode, setMode] = useState<PickerMode>("grid");
  const [previewId, setPreviewId] = useState<string | null>(selectedMusicId);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  const preview = (id: string) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (previewId === id && isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    setPreviewId(id);
    audio.currentTime = 0;
    void audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const runAi = () => {
    setMode("loading");
    audioRef.current?.pause();
    setIsPlaying(false);
    window.setTimeout(() => setMode("results"), 1200);
  };

  const switchTab = (nextTab: MusicTab) => {
    setTab(nextTab);
    setMode("grid");
    audioRef.current?.pause();
    setIsPlaying(false);
  };

  return (
    <div className="picker-backdrop" role="dialog" aria-modal="true" aria-label="选择音乐">
      <audio ref={audioRef} src={VIDEO_SRC} onEnded={() => setIsPlaying(false)} />
      <div className="music-picker">
        <button type="button" className="picker-handle" aria-label="关闭音乐选择" onClick={onClose} />
        <div className="picker-title-row">
          <div><span>为这组图文配乐</span><small>试听后选择你喜欢的音乐</small></div>
          <button type="button" onClick={onClose} aria-label="关闭">×</button>
        </div>

        {mode === "grid" && (
          <>
            <div className="music-search">⌕　搜索歌名 / 歌手 / 情绪</div>
            <nav className="music-tabs" aria-label="音乐分类">
              {(["推荐", "热门", "收藏", "音乐馆"] as MusicTab[]).map((item) => (
                <button
                  type="button"
                  key={item}
                  className={tab === item ? "active" : ""}
                  onClick={() => switchTab(item)}
                >
                  {item}
                  {item === "音乐馆" && <em>NEW</em>}
                </button>
              ))}
            </nav>
            {tab === "音乐馆" ? (
              <>
                <button type="button" className="ai-recommend-button" onClick={runAi}>
                  <span className="ai-spark">✦</span>
                  <span><strong>AI 一键推荐</strong><small>视觉搜索 · 语义理解 · 氛围匹配</small></span>
                  <span>›</span>
                </button>
                <div className="library-grid">
                  {musicItems.map((item) => (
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
              </>
            ) : (
              <div className="song-list">
                {musicItems.slice(0, 4).map((item, index) => (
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

        {mode === "loading" && (
          <div className="ai-loading">
            <div className="scanner-orbit"><span>✦</span></div>
            <h3>AI 正在理解你的图片</h3>
            <p>分析色彩、内容与情绪氛围...</p>
            <div className="loading-steps">
              <span>✓ 视觉特征</span><span>✓ 语义场景</span><span>◌ 氛围匹配</span>
            </div>
          </div>
        )}

        {mode === "results" && (
          <div className="ai-results">
            <div className="results-heading">
              <div><span className="eyebrow">AI MATCH · 模拟结果</span><h3>为你找到 10 首氛围音乐</h3></div>
              <button type="button" onClick={() => setMode("grid")}>返回</button>
            </div>
            <div className="result-carousel">
              {musicItems.map((item, index) => (
                <article
                  key={item.id}
                  className={previewId === item.id ? "selected" : ""}
                >
                  <span className="rank-badge">TOP {index + 1}</span>
                  <button type="button" className="result-vinyl-button" onClick={() => preview(item.id)}>
                    <Vinyl item={item} large playing={previewId === item.id && isPlaying} />
                    <span className="play-badge">{previewId === item.id && isPlaying ? "Ⅱ" : "▶"}</span>
                  </button>
                  <h4>{item.title}</h4>
                  <p>{item.artist} · {item.duration}</p>
                  <div className="match-row"><span>氛围匹配度</span><strong>{item.match}%</strong></div>
                  <div className="match-bar"><span style={{ width: `${item.match}%` }} /></div>
                  <small className="match-reason">✦ {item.reason}</small>
                  <button type="button" className="select-result-button" onClick={() => preview(item.id)}>
                    {previewId === item.id ? "已选中 · 点击试听" : "选择这首音乐"}
                  </button>
                </article>
              ))}
            </div>
            <p className="swipe-hint">‹　左右滑动查看更多　›</p>
          </div>
        )}

        {mode !== "loading" && (
          <div className="picker-confirm-bar">
            <div>
              {previewId ? (
                <>
                  <strong>{musicItems.find((item) => item.id === previewId)?.title}</strong>
                  <small>{isPlaying ? "正在试听" : "已选择"}</small>
                </>
              ) : (
                <span>请选择一首音乐</span>
              )}
            </div>
            <button
              type="button"
              disabled={!previewId}
              onClick={() => previewId && onConfirm(previewId)}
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
  onNavigate,
}: {
  selectedMusic: MusicItem | null;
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
        <img src={POSTER_SRC} alt="" />
        <div><strong>生活碎片</strong><small>刚刚 · 图文作品</small></div>
        <span>♫</span>
      </div>
      <button type="button" className="success-home-button" onClick={() => onNavigate("feed")}>
        回到首页
      </button>
      <small className="success-note">抖音音乐小助手 · Demo 闭环完成</small>
    </section>
  );
}

export default function Home() {
  const [screen, setScreen] = useState<Screen>("feed");
  const [state, setState] = useState<DemoState>(initialState);
  const [storageReady, setStorageReady] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) setState({ ...initialState, ...JSON.parse(saved) });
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

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1800);
  };

  const navigate = (nextScreen: Screen) => {
    setPickerOpen(false);
    setScreen(nextScreen);
    window.scrollTo(0, 0);
  };

  const toggleCollection = () => {
    setState((current) => ({ ...current, isCollected: !current.isCollected }));
    showToast(state.isCollected ? "已从音乐馆移除" : "已收藏到音乐馆 ♪");
  };

  const toggleFavorite = () => {
    setState((current) => ({ ...current, isFavorited: !current.isFavorited }));
    showToast(state.isFavorited ? "已取消收藏" : "已收藏作品");
  };

  const confirmMusic = (id: string) => {
    setState((current) => ({ ...current, selectedMusicId: id }));
    setPickerOpen(false);
    showToast("配乐已添加");
  };

  const publish = () => {
    setState((current) => ({ ...current, isPublished: true }));
    navigate("success");
  };

  const selectedMusic =
    musicItems.find((item) => item.id === state.selectedMusicId) ?? null;

  return (
    <main className="app-stage">
      <div className="phone-shell">
        {screen === "feed" && (
          <FeedScreen
            state={state}
            onFavorite={toggleFavorite}
            onCollect={toggleCollection}
            onNavigate={navigate}
            showToast={showToast}
          />
        )}
        {screen === "profile" && <ProfileScreen onNavigate={navigate} />}
        {screen === "functions" && <FunctionsScreen onNavigate={navigate} />}
        {screen === "library" && (
          <LibraryScreen collected={state.isCollected} onNavigate={navigate} />
        )}
        {screen === "create" && (
          <CreateScreen
            selectedMusic={selectedMusic}
            onNavigate={navigate}
            onOpenPicker={() => setPickerOpen(true)}
            onPublish={publish}
          />
        )}
        {screen === "success" && (
          <SuccessScreen selectedMusic={selectedMusic} onNavigate={navigate} />
        )}
        {pickerOpen && (
          <MusicPicker
            selectedMusicId={state.selectedMusicId}
            onClose={() => setPickerOpen(false)}
            onConfirm={confirmMusic}
          />
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
      <p className="desktop-hint">建议使用手机竖屏浏览 · 可直接扫码或打开链接演示</p>
    </main>
  );
}
