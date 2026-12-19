import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useReducer, useCallback, lazy, Suspense } from 'react';
import { 
  ChevronRight,
  Star, 
  Film,
  Filter,
  Check,
  X,
  Upload,
  Download,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { flushSync } from 'react-dom';
import Confetti from 'react-confetti';
import { MOCK_MOVIES } from './constants';
import { Movie, MovieCastDetail } from './types';
import { ensureAnonymousSession, getSupabaseClient, signInAnonymously } from './lib/supabaseClient';
import { invokeGenerateFilmDna } from './lib/generateFilmDna';
import { loadFilmDnaGraph, saveFilmDnaGraph } from './lib/filmDnaGraphStore';
import { hydrateFilmDnaTreePosters, normalizeFilmTitleKey } from './lib/filmDnaPosterHydration';
import { VhsErrorBoundary } from './components/VhsErrorBoundary';
import { VhsSidebarEntry, VhsSidebarPosterReturn } from './components/VhsSidebarEntry';
import { findVhsSleeve, vhsPreviewHeaderLabel } from './lib/vhsSleeveCatalog';
const FilmDnaPanel = lazy(() => import('./components/FilmDnaOverlay'));
const VhsBoxViewer = lazy(() => import('./components/VhsBoxViewer'));
import type { FilmDnaNode, FilmDnaTree } from './types/filmDna';
import {
  deletePublicMovie,
  loadPublicMovieDetails,
  loadPublicMovies,
  migrateLocalStorageOnce,
  migrateSavedMoviesToPublic,
  subscribeToPublicMovies,
  syncPublicMoviePosterFromStorage,
  updatePublicMoviePoster,
  updatePublicMovieTrailerUrl,
  uploadPublicPosterFileAndSign,
  upsertPublicMovie,
} from './lib/filmbaseSupabase';
import {
  LIBRARY_STARTUP_BLOCK_BUDGET_MS,
  nextHydrationFrame,
  readCachedPublicLibrary,
  writeCachedPublicLibrary,
} from './lib/libraryStartup';
import { isPublicStoragePosterUrl, posterFrameMode, resolvePosterDisplayUrl } from './lib/posterFrameState';
import { withPublicPosterUrl } from './lib/posterPublicUrl';
import { PosterFrame } from './components/PosterFrame';
import { LibraryLoadingWall } from './components/LibraryLoadingWall';
import type { LibraryLoadingWallPoster } from './lib/libraryLoadingWallPosters';
import { useLoadingPosterGlowSettings } from './lib/loadingPosterGlowSettings';
import {
  loadingWallPostersShuffleKey,
  selectLoadingWallPosters,
} from './lib/libraryLoadingWallPosters';
import {
  prefetchLoadingWallManifestPool,
  publicLoadingWallThumbPosters,
} from './lib/loadingWallManifestClient';
import {
  countLoadingWallThumbSlots,
  selectLoadingWallRoundItems,
  type LoadingWallManifestItem,
} from './lib/loadingWallThumb';
import { computeLoadingWallLayout } from './lib/libraryLoadingWallLayout';
import { syncLoadingWallThumbForMovie } from './lib/syncLoadingWallThumb';
import { SidebarSectionLabelShimmer } from './components/SidebarSectionLabelShimmer';
import { FlipboardCounter } from './components/FlipboardCounter';
import { LibraryGridGeometryProbe } from './components/LibraryGridGeometryProbe';
import {
  getPosterSizeLevelsForGridWidth,
  LIBRARY_GRID_WIDTH_EPSILON_PX,
  nearestPosterSizeLevelIndex,
  observeGridContentWidthPx,
  observeLibraryGridLayoutMetrics,
} from './lib/libraryGridGeometry';
import {
  resolveSidebarAllFilmsCount,
  selectLoadingSidebarAllFilmsCount,
  type SidebarAllFilmsCountState,
} from './lib/librarySidebarFilmsCount';
import {
  SIDEBAR_FILTER_LOADING_OPACITY,
  SIDEBAR_FILTER_REVEAL_OPACITY_FROM,
  SIDEBAR_FILTER_SECTION_REVEAL_MS,
  playSidebarSectionFlip,
  useSidebarFilterStaggerReveal,
} from './lib/sidebarFilterStaggerReveal';
import { ClearSearchButton } from './components/ClearSearchButton';
import GenreSidebarItem, { GENRE_HOVER_ICON_SLUGS } from './components/GenreSidebarItem';
import {
  loadGenreSidebarOrder,
  mergeGenreSidebarOrder,
  saveGenreSidebarOrder,
} from './lib/genreSidebarOrder';
import {
  isGenreMixMockEnabled,
  previewGenreRows,
} from './lib/previewSidebarMorph';
import {
  filterMoviesByLibraryTitleSearch,
  movieTitleMatchesLibrarySearch,
  nextPreviewSearchHighlightIndex,
} from './lib/previewLibrarySearch';

/**
 * 共享库不可用时显示的本地片单。去掉三部不在当前演示库里的 seed。
 */
function seedLibraryMovies(): Movie[] {
  return MOCK_MOVIES.filter(
    (movie) => !['Avatar', 'Blade Runner 2049', 'Dune: Part One'].includes(movie.title),
  );
}

/**
 * 列表刷新不含详情列时，保留已经加载过的剧情和卡司。
 *
 * @param previous 当前影片
 * @param incoming 新的列表行
 */
function mergeMovieDetails(previous: Movie, incoming: Movie): Movie {
  const keepText = (incomingValue: string | undefined, previousValue: string | undefined) =>
    incomingValue && incomingValue.trim() ? incomingValue : previousValue;
  return {
    ...incoming,
    plot: keepText(incoming.plot, previous.plot),
    writer: keepText(incoming.writer, previous.writer),
    tagline: keepText(incoming.tagline, previous.tagline),
    releaseDate: keepText(incoming.releaseDate, previous.releaseDate),
    countryOfOrigin: keepText(incoming.countryOfOrigin, previous.countryOfOrigin),
    boxOffice: keepText(incoming.boxOffice, previous.boxOffice),
    alsoKnownAs: incoming.alsoKnownAs?.length ? incoming.alsoKnownAs : previous.alsoKnownAs,
    productionCompanies: incoming.productionCompanies?.length
      ? incoming.productionCompanies
      : previous.productionCompanies,
    castDetails: incoming.castDetails?.length ? incoming.castDetails : previous.castDetails,
    posterExternalUrl: incoming.posterExternalUrl?.trim()
      ? incoming.posterExternalUrl
      : previous.posterExternalUrl,
    posterUrl: incoming.posterUrl?.trim()
      ? incoming.posterUrl
      : previous.posterUrl,
  };
}

/**
 * `search-movies` Edge Function 返回的单条命中（展示建议时仅保留 `imdbId` 非空的项）。
 */
type MovieSearchHit = {
  tmdbId: number;
  imdbId: string | null;
  title: string;
  originalTitle: string;
  releaseDate: string;
  year: number | null;
  posterUrl: string | null;
  overview: string;
  popularity: number;
  voteAverage: number;
  /** TMDb credits 导演；搜索 API 未返回时视为缺失。 */
  director?: string;
};

/**
 * 从搜索命中构造快加占位 `Movie`（`isMetadataPending`，待 enrich 完成后替换）。
 *
 * @param hit 已保证含非空 `imdbId` 的搜索命中
 */
/** 海报预览 Info Mode：标签 / 演员名强调色（与工具栏 Edit 等 `#EA9794` 一致）。 */
const POSTER_PREVIEW_INFO_ACCENT_CLASS = 'text-[#EA9794]';

/** Info Mode 手写强调层：仅用于 Plot 标签、主创标签和演员名。 */
const POSTER_PREVIEW_INFO_HANDWRITTEN_ACCENT_CLASS =
  `font-['Gochi_Hand'] text-[18px] font-normal ${POSTER_PREVIEW_INFO_ACCENT_CLASS}`;

/**
 * Info Mode 卡司全量行（无条数截断、无「……」占位），优先 `castDetails`，否则退回 `cast` 纯名。
 *
 * @param movie 当前预览影片
 */
function getPosterPreviewInfoCastRowsFull(movie: Movie): { name: string; character: string }[] {
  const details = (movie.castDetails ?? []).filter((c) => (c.name ?? '').trim().length > 0);
  if (details.length > 0) {
    return details.map((c) => ({
      name: (c.name ?? '').trim(),
      character: (c.character ?? '').trim(),
    }));
  }
  const names = (movie.cast ?? [])
    .map((n) => (typeof n === 'string' ? n.trim() : ''))
    .filter(Boolean);
  return names.map((name) => ({ name, character: '' }));
}

/**
 * 海报预览 Info Mode 卡司：解析用于 `getPosterPreviewInfoCastRowsFull` 的 `Movie`。
 * `posterPreviewMovie` 在打开预览时快照，enrich 后 `castDetails` 可能在 `selectedMovie` / `movies` 中已更新；
 * 若当前选中片与预览同 id，优先用 `selectedMovie`（满足「与选中行同源」）；否则用库中最新行，最后回退快照。
 *
 * @param posterPreview 预览状态中的影片
 * @param selected 主区当前选中影片（可为 null）
 * @param library 影片列表（与网格/列表同源）
 */
function resolvePosterPreviewInfoCastSourceMovie(
  posterPreview: Movie,
  selected: Movie | null,
  library: Movie[],
): Movie {
  if (selected?.id === posterPreview.id) return selected;
  return library.find((m) => m.id === posterPreview.id) ?? posterPreview;
}

/** Info Mode 正文字号与字重（14px、semibold）；行距默认 20px，仅 Plot 段使用 28px。 */
const POSTER_PREVIEW_INFO_BODY_CLASS = 'text-[14px] font-semibold leading-5';

/** Info Mode Plot 段落：与正文块相同字号字重，行距 28px。 */
const POSTER_PREVIEW_INFO_PLOT_CLASS = 'text-[14px] font-semibold leading-[28px]';

/**
 * Crew / Cast / Details 共用双列模板：两列各 264px，`gap-x-4`（16px）为列间距；
 * `max-w-[544px] mx-auto` 在 `max-w-[604px]` 的 section 内水平居中，等效总宽
 * `30 + 264 + 16 + 264 + 30`（px）。
 */
const POSTER_PREVIEW_INFO_ALIGNED_GRID_CLASS =
  'grid w-full max-w-[544px] mx-auto grid-cols-[264px_264px] gap-x-4';

/**
 * 双列栅格左侧标签列（及卡司演员名列）：定宽 264px、右对齐；`justify-self-end` 贴齐两列中线；
 * `break-words` 使长标签 / 姓名在边界内换行。
 */
const POSTER_PREVIEW_INFO_LABEL_COL_CLASS = `min-w-0 w-[264px] max-w-[264px] justify-self-end break-words text-right ${POSTER_PREVIEW_INFO_ACCENT_CLASS}`;

/**
 * 双列栅格右侧数值列（及 Info Mode 卡司「角色」列）：定宽 264px；
 * `justify-self-start` 避免 grid 子项 stretch；`break-words` 使长文案在边界内换行。
 */
const POSTER_PREVIEW_INFO_VALUE_COL_CLASS =
  'min-w-0 w-[264px] max-w-[264px] justify-self-start break-words text-left text-white';

/**
 * 将 ISO 3166-1 alpha-2 转为区域指示符旗帜 emoji。
 *
 * @param code 两字母国家码，如 `US`
 */
function iso3166Alpha2ToFlagEmoji(code: string): string {
  const c = code.trim().toUpperCase();
  if (c.length !== 2 || !/^[A-Z]{2}$/.test(c)) return '';
  const base = 0x1f1e6;
  return String.fromCodePoint(
    base + (c.charCodeAt(0) - 65),
    base + (c.charCodeAt(1) - 65),
  );
}

/** Info Mode「国家/地区」常见英文名 / 别名 → ISO3166-1 alpha-2（用于国旗前缀展示）。 */
const POSTER_PREVIEW_COUNTRY_NAME_TO_ISO2: Record<string, string> = {
  afghanistan: 'AF',
  albania: 'AL',
  algeria: 'DZ',
  argentina: 'AR',
  australia: 'AU',
  austria: 'AT',
  bangladesh: 'BD',
  belgium: 'BE',
  brazil: 'BR',
  bulgaria: 'BG',
  canada: 'CA',
  chile: 'CL',
  china: 'CN',
  colombia: 'CO',
  croatia: 'HR',
  cuba: 'CU',
  'czech republic': 'CZ',
  czechia: 'CZ',
  denmark: 'DK',
  egypt: 'EG',
  england: 'GB',
  estonia: 'EE',
  finland: 'FI',
  france: 'FR',
  georgia: 'GE',
  germany: 'DE',
  greece: 'GR',
  'hong kong': 'HK',
  hungary: 'HU',
  iceland: 'IS',
  india: 'IN',
  indonesia: 'ID',
  iran: 'IR',
  iraq: 'IQ',
  ireland: 'IE',
  israel: 'IL',
  italy: 'IT',
  japan: 'JP',
  korea: 'KR',
  latvia: 'LV',
  lebanon: 'LB',
  lithuania: 'LT',
  luxembourg: 'LU',
  malaysia: 'MY',
  mexico: 'MX',
  morocco: 'MA',
  netherlands: 'NL',
  'new zealand': 'NZ',
  nigeria: 'NG',
  norway: 'NO',
  pakistan: 'PK',
  peru: 'PE',
  philippines: 'PH',
  poland: 'PL',
  portugal: 'PT',
  romania: 'RO',
  russia: 'RU',
  'saudi arabia': 'SA',
  scotland: 'GB',
  serbia: 'RS',
  singapore: 'SG',
  slovakia: 'SK',
  slovenia: 'SI',
  'south africa': 'ZA',
  'south korea': 'KR',
  spain: 'ES',
  sweden: 'SE',
  switzerland: 'CH',
  taiwan: 'TW',
  thailand: 'TH',
  turkey: 'TR',
  ukraine: 'UA',
  'united arab emirates': 'AE',
  'united kingdom': 'GB',
  'united states': 'US',
  'united states of america': 'US',
  america: 'US',
  usa: 'US',
  'u.s.': 'US',
  'u.s.a.': 'US',
  vietnam: 'VN',
  wales: 'GB',
  uk: 'GB',
  'great britain': 'GB',
};

/**
 * 从「国家/地区」字段解析逗号分隔的多国名，生成去重后的国旗 emoji 前缀（空格分隔）。
 *
 * @param raw 原始字符串，如 `United States` 或 `Germany, United States, United Kingdom`
 */
function countryOfOriginToFlagPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '—') return '';
  const parts = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const flags: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const key = part
      .toLowerCase()
      .replace(/\./g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const iso = POSTER_PREVIEW_COUNTRY_NAME_TO_ISO2[key];
    if (!iso) continue;
    const emoji = iso3166Alpha2ToFlagEmoji(iso);
    if (!emoji || seen.has(emoji)) continue;
    seen.add(emoji);
    flags.push(emoji);
  }
  return flags.length ? `${flags.join(' ')} ` : '';
}

/**
 * 将金额标量格式化为固定一位小数的字符串（用于 M/B/K 后缀），如 `461.0`、`131.1`、`1.2`。
 *
 * @param scaled 已除以单位（如 1e6）的数值
 */
function formatPosterPreviewMoneyScaled(scaled: number): string {
  const rounded = Math.round(scaled * 10) / 10;
  return rounded.toFixed(1);
}

/**
 * Info Mode「Box Office (US & Canada)」展示用紧凑金额（不修改存储字段）。
 * 无法解析或空 / `—` / `N/A` 时返回 `—`。
 *
 * @param raw 原始文案，如 `$460,998,507`
 */
function formatPosterPreviewInfoBoxOfficeDisplay(raw: string): string {
  const s = raw.trim();
  if (!s || s === '—' || /^n\/a$/i.test(s)) return '—';
  const digits = s.replace(/,/g, '').replace(/[^\d]/g, '');
  if (!digits) return '—';
  const n = Number(digits);
  if (!Number.isFinite(n) || n <= 0) return '—';

  if (n >= 1_000_000_000) {
    return `$${formatPosterPreviewMoneyScaled(n / 1_000_000_000)}B`;
  }
  if (n >= 1_000_000) {
    return `$${formatPosterPreviewMoneyScaled(n / 1_000_000)}M`;
  }
  if (n >= 1_000) {
    return `$${formatPosterPreviewMoneyScaled(n / 1_000)}K`;
  }
  return `$${n.toLocaleString('en-US')}`;
}

/**
 * 海报预览 Info Mode：剧情块（最大宽 420px；外层 `flex justify-center` 避免 `flex-col` 子项
 * `w-full` 被拉满整行导致「块」看起来贴左；正文仍左对齐便于长段阅读）。
 *
 * @param plot 剧情文案
 */
function PosterPreviewInfoPlotBlock({ plot, genres }: { plot: string; genres: string[] }) {
  const body = plot.trim() || '—';
  const genreLabels = uniqueNormalizedGenreLabels(genres ?? []);
  return (
    <div className="flex w-full shrink-0 justify-center">
      <section className="w-full min-w-0 max-w-[420px]" aria-label="Plot">
        <p className={`text-left ${POSTER_PREVIEW_INFO_PLOT_CLASS} whitespace-pre-wrap`}>
          <span className={`${POSTER_PREVIEW_INFO_HANDWRITTEN_ACCENT_CLASS} underline underline-offset-2`}>
            PLOT:
          </span>
          <span className="text-white">
            {' '}
            {body}
            {genreLabels.length > 0 ? (
              <span
                className="inline-flex items-center gap-2 align-middle"
                style={{ marginLeft: 8, verticalAlign: 'middle' }}
                aria-label="Genres"
              >
                {genreLabels.map((label) => (
                  <span key={`plot-genre-${genreLabelToIconSlug(label)}-${label}`}>
                    <PosterGenreIconWithTooltip label={label} useHoverAsset />
                  </span>
                ))}
              </span>
            ) : null}
          </span>
        </p>
      </section>
    </div>
  );
}

/**
 * 海报预览 Info Mode：主创（独立双列栅格，标签列定宽右对齐）。
 * 「Director」「Writers」标签左侧各附 16×16 图标，图标与标签间距 8px（`gap-2`）；
 * 标签行 `items-start`，多行姓名时与右侧首行上对齐。
 *
 * @param director 导演
 * @param writer 编剧
 */
function PosterPreviewInfoCrewBlock({ director, writer }: { director: string; writer: string }) {
  return (
    <section
      className="mx-auto mt-[40px] w-full max-w-[604px]"
      aria-label="Director and writers"
    >
      <div className={`${POSTER_PREVIEW_INFO_ALIGNED_GRID_CLASS} gap-y-2 ${POSTER_PREVIEW_INFO_BODY_CLASS}`}>
        <div
          className={`${POSTER_PREVIEW_INFO_LABEL_COL_CLASS} ${POSTER_PREVIEW_INFO_HANDWRITTEN_ACCENT_CLASS} flex items-start justify-end gap-2`}
        >
          <img
            draggable={false}
            src="/icons/director.svg"
            alt=""
            width={20}
            height={20}
            className="pointer-events-none h-5 w-5 shrink-0"
            decoding="async"
            aria-hidden
          />
          <span>Director</span>
        </div>
        <div className={POSTER_PREVIEW_INFO_VALUE_COL_CLASS}>{(director ?? '').trim() || '—'}</div>
        <div
          className={`${POSTER_PREVIEW_INFO_LABEL_COL_CLASS} ${POSTER_PREVIEW_INFO_HANDWRITTEN_ACCENT_CLASS} flex items-start justify-end gap-2`}
        >
          <img
            draggable={false}
            src="/icons/writer.svg"
            alt=""
            width={20}
            height={20}
            className="pointer-events-none h-5 w-5 shrink-0"
            decoding="async"
            aria-hidden
          />
          <span>Writers</span>
        </div>
        <div className={POSTER_PREVIEW_INFO_VALUE_COL_CLASS}>{(writer ?? '').trim() || '—'}</div>
      </div>
    </section>
  );
}

/**
 * 海报预览 Info Mode：卡司（独立双列栅格；约 15 行可视高度，超出区域内滚动）。
 * 行数据必须由 `getPosterPreviewInfoCastRowsFull` 生成，禁止直接 `castDetails.map` / `cast.map`。
 *
 * @param movie 传入 `resolvePosterPreviewInfoCastSourceMovie(...)` 的结果或其它已解析的 `Movie`
 */
function PosterPreviewInfoCastBlock({ movie }: { movie: Movie }) {
  const rows = getPosterPreviewInfoCastRowsFull(movie);

  return (
    <section className="mx-auto mt-6 w-full max-w-[604px] min-w-0" aria-label="Cast">
      {rows.length === 0 ? (
        <div className={`${POSTER_PREVIEW_INFO_ALIGNED_GRID_CLASS} gap-y-1.5 ${POSTER_PREVIEW_INFO_BODY_CLASS}`}>
          <div className={POSTER_PREVIEW_INFO_LABEL_COL_CLASS}>—</div>
          <div className={POSTER_PREVIEW_INFO_VALUE_COL_CLASS} aria-hidden>
            {'\u00A0'}
          </div>
        </div>
      ) : (
        <div
          className="filmbase-scrollbar-subtle max-h-[calc(15*1.25rem+14*0.375rem)] min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain"
          onWheel={(e) => e.stopPropagation()}
        >
          <div className={`${POSTER_PREVIEW_INFO_ALIGNED_GRID_CLASS} gap-y-1.5 ${POSTER_PREVIEW_INFO_BODY_CLASS}`}>
            {rows.map((row, idx) => (
              <React.Fragment key={`cast-${idx}-${row.name}`}>
                <div className={`${POSTER_PREVIEW_INFO_LABEL_COL_CLASS} ${POSTER_PREVIEW_INFO_HANDWRITTEN_ACCENT_CLASS}`}>
                  {row.name}
                </div>
                <div className={POSTER_PREVIEW_INFO_VALUE_COL_CLASS}>
                  {(row.character ?? '').trim() || '\u00A0'}
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * 海报预览 Info Mode：发行与制片等详情（独立双列栅格，数值列可换行）。
 *
 * @param movie 当前预览影片
 */
function PosterPreviewInfoDetailsBlock({ movie }: { movie: Movie }) {
  const releaseDate = (movie.releaseDate ?? '').trim();
  const runtimeRaw = (movie.runtime ?? '').trim();
  const runtimeValue =
    runtimeRaw && /^\d+$/.test(runtimeRaw) ? `${runtimeRaw} min` : runtimeRaw;
  const ratedValue = (movie.contentRating ?? '').trim();
  const countryValue = (movie.countryOfOrigin ?? '').trim();
  const boxOfficeValueRaw = (movie.boxOffice ?? '').trim();
  const boxOfficeValue = formatPosterPreviewInfoBoxOfficeDisplay(boxOfficeValueRaw);
  const productionCompaniesValue =
    (movie.productionCompanies ?? []).filter(Boolean).join(', ').trim();

  const rows = [
    { label: 'Release date', value: releaseDate || '—' },
    runtimeValue ? { label: 'Runtime', value: runtimeValue } : null,
    ratedValue ? { label: 'Rated', value: ratedValue } : null,
    { label: 'Country of origin', value: countryValue || '—' },
    { label: 'Box office', value: boxOfficeValue || '—' },
    { label: 'Production companies', value: productionCompaniesValue || '—' },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <section className="mx-auto mt-6 w-full max-w-[604px]" aria-label="Release and production details">
      <div className={`${POSTER_PREVIEW_INFO_ALIGNED_GRID_CLASS} gap-y-2 ${POSTER_PREVIEW_INFO_BODY_CLASS}`}>
        {rows.map((row) => {
          const flagPrefix =
            row.label === 'Country of origin' ? countryOfOriginToFlagPrefix(row.value) : '';
          return (
            <React.Fragment key={row.label}>
              <div className={POSTER_PREVIEW_INFO_LABEL_COL_CLASS}>{row.label}</div>
              <div className={POSTER_PREVIEW_INFO_VALUE_COL_CLASS}>
                {flagPrefix}
                {row.value}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </section>
  );
}

function buildPlaceholderMovieFromSearchHit(hit: MovieSearchHit & { imdbId: string }): Movie {
  const imdbId = hit.imdbId.trim().toLowerCase();
  const year =
    typeof hit.year === 'number' && Number.isFinite(hit.year)
      ? hit.year
      : hit.releaseDate && /^\d{4}/.test(hit.releaseDate)
        ? parseInt(hit.releaseDate.slice(0, 4), 10) || 0
        : 0;
  const posterUrl =
    typeof hit.posterUrl === 'string' && hit.posterUrl.trim() ? hit.posterUrl.trim() : '';
  return {
    id: imdbId,
    title: hit.title?.trim() || 'Unknown',
    year,
    genre: [],
    director: '',
    cast: [],
    imdbRating: 0,
    rottenTomatoes: 0,
    personalRating: 0,
    runtime: '',
    posterUrl,
    trailerUrl: '',
    isFavorite: false,
    language: '',
    isRecentlyAdded: true,
    dateAdded: Date.now(),
    contentRating: '',
    plot: '',
    writer: '',
    tagline: '',
    releaseDate: typeof hit.releaseDate === 'string' ? hit.releaseDate : '',
    countryOfOrigin: '',
    alsoKnownAs: [],
    productionCompanies: [],
    boxOffice: '',
    castDetails: [],
    isMetadataPending: true,
  };
}

/**
 * 规范化标题用于身份键：小写、trim、去掉标点类字符、合并连续空白。
 */
function normalizeTitleForIdentity(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 判断 Add Movie 搜索建议是否已在当前库中：`imdbId` 与 `movie.id` 一致，或规范化标题 + 年份与已有条目一致。
 *
 * @param hit — `search-movies` 单条命中。
 * @param list — 当前片单 `Movie[]`。
 */
function isAddMovieSearchSuggestionInLibrary(hit: MovieSearchHit, list: Movie[]): boolean {
  const imdb = typeof hit.imdbId === 'string' ? hit.imdbId.trim().toLowerCase() : '';
  if (imdb && list.some((m) => m.id.toLowerCase() === imdb)) return true;

  const nt = normalizeTitleForIdentity(hit.title);
  if (!nt) return false;
  const y = hit.year;
  if (y == null || !Number.isFinite(y)) return false;

  return list.some((m) => normalizeTitleForIdentity(m.title) === nt && m.year === y);
}

/** `public/icons` 下已有素材的类型 slug（与 `{slug}.svg` 文件名一致）。 */
const SIDEBAR_GENRE_ICON_SLUGS = new Set([
  'action',
  'adventure',
  'animation',
  'biography',
  'comedy',
  'crime',
  'documentary',
  'drama',
  'family',
  'fantasy',
  'film-noir',
  'game-show',
  'history',
  'horror',
  'music',
  'musical',
  'mystery',
  'news',
  'reality-tv',
  'romance',
  'sci-fi',
  'short',
  'sport',
  'talk-show',
  'thriller',
  'tv-movie',
  'war',
  /** `lasso.svg`：用于展示标签 `Western`（见 `genreLabelToIconSlug`）。 */
  'lasso',
]);

/**
 * 侧栏与筛选用的 genre 展示标签：合并 Sci-Fi 诸写法，不写回 `movie.genre`。
 *
 * @param g 原始 genre 字符串
 * @returns 去首尾空白；`science fiction` / `sci fi` / `sci-fi`（大小写不敏感）返回 `Sci-Fi`，否则返回 trim 原串
 */
function normalizeGenreDisplayLabel(g: string): string {
  const t = g.trim();
  const lower = t.toLowerCase();
  if (lower === 'science fiction' || lower === 'sci fi' || lower === 'sci-fi') {
    return 'Sci-Fi';
  }
  return t;
}

function isMovieRecentlyAdded(movie: Movie): boolean {
  const addedAt =
    typeof movie.dateAdded === 'number'
      ? movie.dateAdded
      : new Date(movie.dateAdded ?? '').getTime();
  if (!Number.isFinite(addedAt)) return false;
  const age = Date.now() - addedAt;
  return age >= 0 && age < 86400000;
}

/**
 * 将片库中的 genre 文案映射为侧栏图标 slug。
 * 无单独设计的类型统一使用 `fallback.svg`。
 *
 * @param label 如 `Sci-Fi`、`War`、`Western`（映射为 `lasso` 素材）、`TV Movie`（`tv-movie`）
 */
function genreLabelToIconSlug(label: string): string {
  const t = label.trim();
  if (!t) return 'fallback';
  const lower = t.toLowerCase();
  if (lower === 'sci fi' || lower === 'science fiction') return 'sci-fi';
  if (lower === 'reality' || lower === 'reality tv' || lower === 'reality-tv') return 'reality-tv';
  if (lower === 'tv movie' || lower === 'tv-movie') return 'tv-movie';
  if (lower === 'western') return 'lasso';
  const slug = lower.replace(/\s+/g, '-');
  if (SIDEBAR_GENRE_ICON_SLUGS.has(slug)) return slug;
  return 'fallback';
}

/**
 * 网格海报 hover 叠层：按片中顺序保留首次出现的展示用 genre，避免 Sci-Fi / Science Fiction 重复图标。
 *
 * @param genres `movie.genre` 原始列表
 */
function uniqueNormalizedGenreLabels(genres: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of genres) {
    const label = normalizeGenreDisplayLabel(raw);
    if (!label) continue;
    if (seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}

/**
 * 影片身份键（规范化标题 + 年份），用于跨 `id` 去重与合并（private > public > seed）。
 */
function getMovieIdentityKey(movie: Pick<Movie, 'title' | 'year'>): string {
  return `${normalizeTitleForIdentity(movie.title)}|${movie.year}`;
}

/**
 * 铺满主内容可用框的缩放（contain）：可小于 1（大图需缩小）或大于 1（小图可放大铺满）。
 *
 * @param nw 自然宽
 * @param nh 自然高
 * @param maxW 可用最大宽
 * @param maxH 可用最大高
 */
function getPreviewFillScale(nw: number, nh: number, maxW: number, maxH: number): number {
  if (nw <= 0 || nh <= 0) return 1;
  return Math.min(maxW / nw, maxH / nh);
}

/**
 * 滑块左端百分数：有效 Fit 比例 `min(1, contain)`×100（不超 1:1 原图）。
 * 返回精确小数百分比；UI label 再单独 round，避免 Fit 端点被取整后偏大导致轻微裁切。
 *
 * @param fitScale `getPreviewFillScale`（contain 倍率，可大于 1）
 */
function getPreviewSliderMinPercent(fitScale: number): number {
  if (!Number.isFinite(fitScale)) return 100;
  return Math.min(100, Math.max(0, Math.min(1, fitScale) * 100));
}

/**
 * 海报预览大图与 Film DNA 中心节点共用的当前展示海报地址。
 *
 * @param movie 预览中的影片
 * @param pendingPosterUrl 选图待 Apply 时的 blob/object URL
 * @param isScopedPosterUploadOpen 是否处于预览内选图流程
 * @param signFailed 这条 Storage 路径的签名已用尽
 */
function getPosterPreviewDisplayedSrc(
  movie: Movie,
  pendingPosterUrl: string | null,
  isScopedPosterUploadOpen: boolean,
  signFailed: boolean,
): string {
  if (isScopedPosterUploadOpen && pendingPosterUrl?.trim()) {
    return pendingPosterUrl.trim();
  }
  return resolvePosterDisplayUrl({
    posterUrl: movie.posterUrl,
    posterExternalUrl: movie.posterExternalUrl,
    hasStoragePath: Boolean(movie.posterStoragePath?.trim()),
    signFailed,
    signedImageFailed: false,
  });
}

/**
 * 预览「宽顶格」缩放上限：`maxW/nw` 与 1:1 取小（原图比视窗窄时不强行放大铺满宽）。
 *
 * @param maxW 可视框最大宽（px）
 * @param nw 原图自然宽（px）
 */
function getPreviewScaleCapByViewportWidth(maxW: number, nw: number): number {
  if (!(nw > 0) || !(maxW > 0)) return 1;
  return Math.min(1, maxW / nw);
}

/** 与滑块取整/浮点误差兼容，判定两档「实际百分比」是否视为同一点。 */
const PREVIEW_ZOOM_PERCENT_NEAR = 0.75;

/**
 * 海报预览缩放滑块右端吸附阈值（百分点）：
 * 拖到 ≥ `max - PREVIEW_ZOOM_SLIDER_SNAP_TO_MAX` 时把受控 value 吸附到 `max`，
 * 让「最右 = 100%」与气泡 `Math.round(s*100)` 及右侧 100 图标 disabled 状态保持一致。
 */
const PREVIEW_ZOOM_SLIDER_SNAP_TO_MAX = 1;

function isNearPreviewZoomPercent(a: number, b: number): boolean {
  return Math.abs(a - b) <= PREVIEW_ZOOM_PERCENT_NEAR;
}

/**
 * 海报点击缩放下一档：Fit → Fit Width → 100% → Fit。
 * 若 Fit 与 Fit Width 等效则退化为 Fit ↔ 100%。
 *
 * @returns `panReset` 为 true 时表示回到 Fit / Fit Width 时居中平移。
 */
function getNextPosterPreviewClickPercent(
  currentPct: number,
  fitPct: number,
  fitWidthPct: number,
): { next: number; panReset: boolean } {
  const sameFitAndWidth = isNearPreviewZoomPercent(fitPct, fitWidthPct);
  if (sameFitAndWidth) {
    if (isNearPreviewZoomPercent(currentPct, fitPct)) return { next: 100, panReset: false };
    if (isNearPreviewZoomPercent(currentPct, 100)) return { next: fitPct, panReset: true };
    if (currentPct < (fitPct + 100) / 2) return { next: 100, panReset: false };
    return { next: fitPct, panReset: true };
  }

  /**
   * Fit 与 Fit Width 数值可能很接近。当前值到达 Fit Width 后，如果先判断 near Fit，
   * 第二次点击会被误吞并重复回到 Fit Width，表现为轻微抖动而不是进到 100%。
   * 因此三档模式下必须优先判断 Fit Width，再判断 Fit。
   */
  if (isNearPreviewZoomPercent(currentPct, fitWidthPct)) return { next: 100, panReset: false };
  if (isNearPreviewZoomPercent(currentPct, fitPct)) return { next: fitWidthPct, panReset: true };
  if (isNearPreviewZoomPercent(currentPct, 100)) return { next: fitPct, panReset: true };
  if (currentPct < (fitPct + fitWidthPct) / 2) return { next: fitWidthPct, panReset: true };
  if (currentPct < (fitWidthPct + 100) / 2) return { next: 100, panReset: false };
  return { next: fitPct, panReset: true };
}

/**
 * 滑块刻度为「实际显示比例 ×100」：`sliderPercent/100` 经 clamp 到
 * `[effectiveFit, 1]`。Fit 可能是 35%，但滑轨仍是 0–100 的真实百分比坐标，
 * 因此 thumb 应显示在 35% 位置，而不是滑轨最左端。
 *
 * @param sFill contain 倍率（可大于 1）
 * @param sliderPercent 滑块当前值（与 UI 刻度一致）
 * @param _sCap 保留参数以兼容调用方；当前最大缩放统一为 1:1，不用宽顶格截断
 */
function getPreviewDisplayScaleFromSlider(
  sFill: number,
  sliderPercent: number,
  _sCap: number,
): number {
  const effectiveFitScale = Math.min(1, sFill);
  const rawScale = sliderPercent / 100;
  return Math.max(effectiveFitScale, Math.min(1, rawScale));
}

/**
 * 海报预览：`maxW` / `maxH` 相对 `mainPreviewHostRef` 矩形各边的内缩（px）。与 overlay 内 `px-*` 独立；0 尽量铺满可用区。
 */
const POSTER_PREVIEW_LAYOUT_PAD_PX = 0;

/** 海报来源 → 全屏预览 hero 动画：矩形（px）。 */
type PreviewHeroRect = { left: number; top: number; width: number; height: number };

type PreviewSourceHeroRequest = {
  sourceViewportRect: PreviewHeroRect;
  naturalSize: { w: number; h: number };
};

type PreviewSourceHeroGeometry = {
  sourceLocalRect: PreviewHeroRect;
  targetLocalRect: PreviewHeroRect;
};

/**
 * @param rect `DOMRect` / `DOMRectReadOnly`
 */
function filmbaseScreenRectFromDOMRect(rect: DOMRectReadOnly): FilmbaseScreenRect {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function intersectRectsReadonly(a: DOMRectReadOnly, b: DOMRectReadOnly): FilmbaseScreenRect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  const width = right - left;
  const height = bottom - top;
  if (!(width >= 48 && height >= 48)) return null;
  return { left, top, width, height };
}

function filmbaseFullscreenGeomTransitionCss(): Pick<
  React.CSSProperties,
  'transitionProperty' | 'transitionDuration' | 'transitionTimingFunction'
> {
  return {
    transitionProperty: 'left, top, width, height, border-radius, box-shadow',
    transitionDuration: `${FILMBASE_FULLSCREEN_TRANSITION_MS}ms`,
    transitionTimingFunction: 'cubic-bezier(0.33, 1, 0.25, 1)',
  };
}

/** 与非全屏 `FilmbaseWindowShellMount` 同一套居中算法对应的 viewport 矩形。 */
function floatingShellViewportRectFromDragCentroid(
  vw: number,
  vh: number,
  shellW: number,
  shellH: number,
  dragOffset: { x: number; y: number },
): FilmbaseScreenRect {
  const cx = vw / 2 + dragOffset.x;
  const cy = vh / 2 + dragOffset.y;
  return {
    left: cx - shellW / 2,
    top: cy - shellH / 2,
    width: shellW,
    height: shellH,
  };
}

/** 与 `posterPreviewLayout` 相同：`maxW`/`maxH` 与 contain 后的 `dispW`/`dispH`。
 *
 * @param hostRect `mainPreviewHostRef` 的 `getBoundingClientRect()`
 * @param nw 海报自然宽
 * @param nh 海报自然高
 * @param sliderPercent 滑块百分数（Fit 左端…`previewSliderMaxPercent` 右端）；刻度与 `sliderPercent/100` 即缩放一致。
 * @param padPx 与 `POSTER_PREVIEW_LAYOUT_PAD_PX` 一致
 */
function computePreviewPosterFrameDims(
  hostRect: DOMRect,
  nw: number,
  nh: number,
  sliderPercent: number,
  padPx: number,
): {
  maxW: number;
  maxH: number;
  dispW: number;
  dispH: number;
  s: number;
  sCap: number;
  sFill: number;
  effectiveFitScale: number;
} {
  const cw = hostRect.width;
  const ch = hostRect.height;
  const maxW = Math.max(80, cw - padPx * 2);
  const maxH = Math.max(80, ch - padPx * 2);
  const sFill = getPreviewFillScale(nw, nh, maxW, maxH);
  const sCap = getPreviewScaleCapByViewportWidth(maxW, nw);
  const effectiveFitScale = Math.min(1, sFill);
  const s = getPreviewDisplayScaleFromSlider(sFill, sliderPercent, sCap);
  return { maxW, maxH, dispW: nw * s, dispH: nh * s, s, sCap, sFill, effectiveFitScale };
}

/**
 * 视口中居中（含 pan）后的海报图像外接矩形，与真实预览内 `img` 的 disp 尺寸一致。
 *
 * @param pan 与 `previewPan` 一致（预览图 `translate` 偏移）
 */
function computePreviewPosterDisplayRect(
  hostRect: DOMRect,
  nw: number,
  nh: number,
  sliderPercent: number,
  padPx: number,
  pan: { x: number; y: number },
): PreviewHeroRect {
  if (hostRect.width < 80 || hostRect.height < 80 || nw <= 0 || nh <= 0) {
    const w = Math.max(80, hostRect.width * 0.5);
    const h = Math.max(80, hostRect.height * 0.5);
    return {
      left: hostRect.left + (hostRect.width - w) / 2,
      top: hostRect.top + (hostRect.height - h) / 2,
      width: w,
      height: h,
    };
  }
  const { dispW, dispH } = computePreviewPosterFrameDims(hostRect, nw, nh, sliderPercent, padPx);
  const cx = hostRect.left + hostRect.width / 2;
  const cy = hostRect.top + hostRect.height / 2;
  return {
    left: cx + pan.x - dispW / 2,
    top: cy + pan.y - dispH / 2,
    width: dispW,
    height: dispH,
  };
}

/** 海报预览打开时容器内 fade+scale 时长（ms）。 */
const POSTER_PREVIEW_ENTER_TRANSITION_MS = 300;

const POSTER_PREVIEW_ENTER_EASING = 'cubic-bezier(0.33, 1, 0.25, 1)';

/**
 * 预览入场：在最终布局位上做 opacity + scale，避免共享元素飞线越界。
 *
 * @param isEnterAnimating 是否处于入场动画
 * @param enterRun 双 rAF 后是否已启动 CSS transition
 */
function getPosterPreviewEnterVisual(isEnterAnimating: boolean, enterRun: boolean) {
  const active = !isEnterAnimating || enterRun;
  return {
    opacity: active ? 1 : 0,
    scale: active ? 1 : 0.92,
    transition: isEnterAnimating
      ? `opacity ${POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}, transform ${POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}`
      : undefined,
  };
}

/**
 * 全屏且交通灯组视觉隐藏（透明不占交互）时，将「Toggle Sidebar」左移以供与侧栏搜索左缘对齐，
 * ≈ `3 × 12px` 圆点宽度 + `gap-2 × 2` + 与 toggle 间距 `gap-3` + 搜索图标中心校正。
 */
const FULLSCREEN_SIDEBAR_TOGGLE_ALIGN_SHIFT_PX = 74;

/**
 * 规范化标题相同且年份相差不超过 1 时，视为同一部影片（用于 seed 1993 vs public 1994 等）。
 */
function titlesMatchYearWithinOne(a: Pick<Movie, 'title' | 'year'>, b: Pick<Movie, 'title' | 'year'>): boolean {
  return (
    normalizeTitleForIdentity(a.title) === normalizeTitleForIdentity(b.title) &&
    Math.abs(a.year - b.year) <= 1
  );
}

/**
 * 在 Map 中查找与 `incoming` 标题相同且年份差 ≤1 的条目键；多命中时取年份最接近的一条。
 */
function findFuzzyMapKey(map: Map<string, Movie>, incoming: Movie): string | null {
  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const [key, val] of map) {
    if (normalizeTitleForIdentity(val.title) !== normalizeTitleForIdentity(incoming.title)) continue;
    const d = Math.abs(val.year - incoming.year);
    if (d > 1) continue;
    if (d < bestDist) {
      bestDist = d;
      bestKey = key;
    }
  }
  return bestKey;
}

/**
 * 在已合并的 Map 中查找与 `source` 属于同一模糊身份簇的那条 `Movie`（用于有序输出）。
 */
function findMergedMovieForSource(map: Map<string, Movie>, source: Movie): Movie | undefined {
  for (const v of map.values()) {
    if (titlesMatchYearWithinOne(v, source)) return v;
  }
  return undefined;
}

/**
 * 共享公共片单首屏排序：按 `dateAdded` 倒序，保留 0/缺省值在末尾；title 升序作为次序。
 * 仅用于初始 hydrate；后续用户切换 `sortMode` 时会被 `filteredMovies` 覆盖。
 */
function sortMoviesForInitialDisplay(list: Movie[]): Movie[] {
  const getMs = (d: Movie['dateAdded']) =>
    typeof d === 'number' ? d : new Date(d || 0).getTime();
  return [...list].sort((a, b) => {
    const da = getMs(a.dateAdded);
    const db = getMs(b.dateAdded);
    if (db !== da) return db - da;
    return (a.title || '').localeCompare(b.title || '');
  });
}

/**
 * 列表 sticky 表头 IMDb / RT 标签。IMDb 单独切换白色 wordmark 与彩色 badge。
 */
const LIST_HEADER_RATINGS_ICON = {
  imdbWordmark: '/icons/ratings/imdb-wordmark.svg',
  imdbBadgeColor: '/icons/ratings/imdb-badge-color.svg',
  rt: '/icons/ratings/rt-source-white.svg',
} as const;

/** List View 表头排序图标：SVG 保持纯白，所有亮度状态由按钮透明度控制。 */
const LIST_HEADER_SORT_ICON = {
  menuClosed: '/icons/sort/sort-menu-chevron-down.svg',
  menuOpen: '/icons/sort/sort-menu-chevron-up.svg',
  neutral: '/icons/sort/sort-neutral.svg',
  descending: '/icons/sort/sort-descending.svg',
  ascending: '/icons/sort/sort-ascending.svg',
} as const;

/** 网格海报尺寸 slider 最小值（px）；再小则 hover overlay 易破版。 */
const GRID_POSTER_SIZE_MIN_PX = 170;
/** 网格海报尺寸 slider 最大值（px）。 */
const GRID_POSTER_SIZE_MAX_PX = 240;
/** 网格海报尺寸候选步长（px）；最终 slider 刻度按当前网格实际列布局去重。 */
const GRID_POSTER_SIZE_STEP_PX = 10;
/** Poster View 网格横向间距；与 `gap-x-6` 一致。 */
const GRID_POSTER_GAP_X_PX = 24;
/** 离散 slider 单段宽度与段间距；总宽度由当前可用段数决定。 */
const GRID_POSTER_SIZE_SLIDER_SEGMENT_W_PX = 24;
const GRID_POSTER_SIZE_SLIDER_SEGMENT_GAP_PX = 2;
/** 首次测量前 / 无法产生至少两个有效布局时保留的安全刻度。 */
const GRID_POSTER_SIZE_FALLBACK_LEVELS = [GRID_POSTER_SIZE_MIN_PX, GRID_POSTER_SIZE_MAX_PX] as const;
/**
 * 海报尺寸滑块 CSS 轨道高度（px）；两端整半圆时半径 = `H/2`。无 `border` / 外描边式阴影，填充色与原先 `accent-white/40` 控件同系（浅白半透明条）。
 */
const POSTER_SIZE_SLIDER_TRACK_H_PX = 6;
/** 拇指 SVG 栅格边长（px），与 `public/icons/poster-size-slider-thumb*.svg` 一致。 */
const POSTER_SIZE_SLIDER_THUMB_PX = 16;

/**
 * 主内容区全屏遮罩（预告片 / 添加影片）的 opacity 过渡，与 `backdrop-blur` 同帧淡出，减轻关闭时「瞬间消失」抖动。
 */
const MAIN_MODAL_OVERLAY_TRANSITION = { duration: 0.3, ease: 'easeInOut' } as const;

/**
 * 上述遮罩内卡片（播放器 / 表单）的 scale+opacity 过渡；略短于遮罩时序时内容先收，遮罩再淡出。
 */
const MAIN_MODAL_PANEL_TRANSITION = { duration: 0.24, ease: 'easeInOut' } as const;

/**
 * 将海报尺寸限制在 slider 合法区间，避免 `value < min` 时自定义拇指 `left` 线性比例变负而冲出轨道。
 *
 * @param px 原始像素值
 */
function clampPosterSizePx(px: number): number {
  return Math.min(GRID_POSTER_SIZE_MAX_PX, Math.max(GRID_POSTER_SIZE_MIN_PX, px));
}

function posterSizeLevelArraysEqual(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** 片库加载音：与 Library hydration 加载态同生命周期。 */
const LIBRARY_LOADING_SOUND_SRC = '/sounds/library-ready.mp3';
/** 预览交互禁用提示音：例如 Z 缩放无可用区间时播放（`public/sounds/ui-disabled.mp3`）。 */
const UI_DISABLED_SOUND_SRC = '/sounds/ui-disabled.mp3';

/** 模拟 macOS 窗口模式（CSS 布局，非浏览器 Fullscreen API）。 */
type WindowMode = 'open' | 'minimized' | 'closed' | 'fullscreen';

/** 最近一次将主窗口收到桌面的操作（决定从桌面恢复时是否播放「自 Dock 展开」动画）。 */
type LastWindowAction = 'minimize' | 'close' | null;

/** 模拟窗口「缩入隐藏 Dock」的 transform 时长（ms），与 CSS `transition` 一致。 */
const FILMBASE_MINIMIZE_TRANSITION_MS = 520;

/** 缩到视口底部中心时的变换；`transform-origin: bottom center` 配合使用。 */
const FILMBASE_MINIMIZED_TRANSFORM = 'translate3d(0, 42vh, 0) scale(0.16)';

const DESKTOP_WALLPAPER_SRC = '/images/desktop-bg.jpg';
const DESKTOP_FILMBASE_ICON_SRC = '/icons/desktop-filmbase-icon.png';
const DESKTOP_FILMBASE_ICON_PRESSED_SRC = '/icons/desktop-filmbase-icon-pressed.png';

/** 桌面模式（非嵌入或未处于 CSS 全屏）下模拟窗口优选宽度（px）。 */
const FILMBASE_DESKTOP_LAUNCH_PREF_WIDTH_PX = 1280;
/** 桌面模式下模拟窗口优选高度（px）。 */
const FILMBASE_DESKTOP_LAUNCH_PREF_HEIGHT_PX = 960;
/**
 * 视口相对窗口的安全余量（px），与 `calc(100vw - 48px)` / `calc(100vh - 48px)` 一致。
 */
const FILMBASE_DESKTOP_LAUNCH_MARGIN_PX = 48;

/** 拖拽时窗口在视口内至少保留的可见宽度（px），防止窗口完全拖出无法找回。 */
const FILMBASE_FLOATING_DRAG_MIN_VISIBLE_X_PX = 80;
/** 拖拽时窗口在视口内至少保留的可见高度（px）。 */
const FILMBASE_FLOATING_DRAG_MIN_VISIBLE_Y_PX = 48;

/** 可调整悬浮窗口的最小宽度/高度（px）。 */
const FILMBASE_FLOATING_MIN_WIDTH_PX = 900;
const FILMBASE_FLOATING_MIN_HEIGHT_PX = 500;

/**
 * 窗口宽度小于等于此值时自动折叠侧栏（复用 `isSidebarOpen`）。
 */
const FILMBASE_SIDEBAR_AUTO_COLLAPSE_AT_WIDTH_PX = 1024;

/** 各筛选区块展开动画缓动，与标题淡入一致。 */
const SIDEBAR_FILTER_SECTION_REVEAL_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
/** hydrate 后筛选标题 chevron 由 `>` 旋至向下的动画时长（ms）。 */
const SIDEBAR_FILTER_CHEVRON_ROTATE_MS = 320;

/**
 * List 表头叠层高度（`py-4` + `min-h-5` 列标题行，px），与行滚动区 `padding-top` 一致。
 */
const LIST_VIEW_TABLE_HEADER_HEIGHT_PX = 36;

/** 视图切换时：已滚动才尝试锚点映射（低于此 `scrollTop` 视为未滚动）。 */
const VIEW_SWITCH_SCROLL_THRESHOLD_PX = 8;

/** 视图切换后：锚点条目与滚动视口顶部的间距（px）。 */
const VIEW_SWITCH_SCROLL_TOP_INSET_PX = 12;

/** 网格行分组：`getBoundingClientRect().top` 容差（px）。 */
const GRID_ROW_TOP_EPSILON_PX = 4;

type LibraryItemGeom = { id: string; top: number; bottom: number; left: number };

/**
 * 按 `filteredMovies` 顺序收集已注册条目的视口几何（跳过未挂载项）。
 */
function collectLibraryItemGeoms(
  orderedMovieIds: string[],
  itemEls: Map<string, HTMLElement>,
): LibraryItemGeom[] {
  const out: LibraryItemGeom[] = [];
  for (const id of orderedMovieIds) {
    const el = itemEls.get(id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    out.push({ id, top: r.top, bottom: r.bottom, left: r.left });
  }
  return out;
}

/**
 * 将网格条目按行分组（同行 `top` 在容差内）。
 */
function groupGridRowsByTop(geoms: LibraryItemGeom[]): LibraryItemGeom[][] {
  if (geoms.length === 0) return [];
  const rows: LibraryItemGeom[][] = [];
  let currentRow: LibraryItemGeom[] = [geoms[0]];
  let rowTop = geoms[0].top;
  for (let i = 1; i < geoms.length; i++) {
    const g = geoms[i];
    if (Math.abs(g.top - rowTop) <= GRID_ROW_TOP_EPSILON_PX) {
      currentRow.push(g);
    } else {
      rows.push(currentRow);
      currentRow = [g];
      rowTop = g.top;
    }
  }
  rows.push(currentRow);
  return rows;
}

/**
 * Poster View → List View：取第一个「整行海报均在视口内」的行，锚点为该行最左影片 id。
 */
function findGridScrollAnchorMovieId(
  container: HTMLElement,
  orderedMovieIds: string[],
  itemEls: Map<string, HTMLElement>,
): string | null {
  const geoms = collectLibraryItemGeoms(orderedMovieIds, itemEls);
  if (geoms.length === 0) return null;

  const { top: cTop, bottom: cBottom } = container.getBoundingClientRect();
  const rows = groupGridRowsByTop(geoms);

  for (const row of rows) {
    const fullyVisible = row.every(
      (g) => g.top >= cTop - 1 && g.bottom <= cBottom + 1,
    );
    if (fullyVisible) {
      const leftmost = row.slice().sort((a, b) => a.left - b.left)[0];
      return leftmost?.id ?? row[0].id;
    }
  }
  return null;
}

/**
 * List View → Poster View：取视口内最靠上的列表行影片 id。
 */
function findListScrollAnchorMovieId(
  container: HTMLElement,
  orderedMovieIds: string[],
  itemEls: Map<string, HTMLElement>,
): string | null {
  const { top: cTop, bottom: cBottom } = container.getBoundingClientRect();
  for (const id of orderedMovieIds) {
    const el = itemEls.get(id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom > cTop && r.top < cBottom) return id;
  }
  return null;
}

/**
 * 将片库条目滚至滚动容器顶部附近（无 smooth，避免视图切换动画）。
 */
function scrollLibraryItemNearTop(
  container: HTMLElement,
  itemEl: HTMLElement,
  topInsetPx: number,
): void {
  const delta =
    itemEl.getBoundingClientRect().top -
    container.getBoundingClientRect().top -
    topInsetPx;
  if (Math.abs(delta) < 1) return;
  container.scrollTop += delta;
}

/**
 * List View 表头与列表行共用的 grid 列布局（单一定义源，避免表头/行错位）。
 * 列序：海报 | 片名（含 hover Play Trailer）| 导演 | 主演 | IMDb | RT | 我的评分。
 * Normal mode and Delete Mode share the same grid. Delete Mode offsets Poster/Title
 * locally (translate-x / margin-left) instead of adding a delete grid column.
 */
const LIST_VIEW_TABLE_GRID_CLASS = 'grid grid-cols-[132px_5.23fr_2.48fr_2.5fr_54px_54px_104px] gap-x-8';

/**
 * 非全屏外层：投影 + 深色外边框。内白凹边由内层 `.filmbase-inner-window-stroke` 绘制，避免被子树 `#050505` 背景盖住。
 */
const FILMBASE_NONFULLSCREEN_OUTER_BOX_SHADOW =
  '0 24px 80px rgba(0, 0, 0, 0.45), 0 8px 24px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(0, 0, 0, 0.45)';

const FILMBASE_NONFULLSCREEN_SHELL_DECORATION: React.CSSProperties = {
  borderRadius: 27,
  boxShadow: FILMBASE_NONFULLSCREEN_OUTER_BOX_SHADOW,
};

/** 叠在内容之上的内凹白描边（`pointer-events:none` overlay）。 */
const FILMBASE_INNER_WINDOW_STROKE_BOX_SHADOW = 'inset 0 0 0 1px rgba(255, 255, 255, 0.30)';

/** 进出模拟全屏的布局动画（非 Fullscreen API）。 */
const FILMBASE_FULLSCREEN_TRANSITION_MS = 400;

/** viewport 快照矩形（FLIP / hero clip）。 */
type FilmbaseScreenRect = { left: number; top: number; width: number; height: number };

/** 模拟全屏进/出的几何动画状态（与 minimize 量级相近）。 */
type FilmbaseFullscreenShellAnim =
  | { phase: 'enter-snap'; rect: FilmbaseScreenRect }
  | { phase: 'enter-expand' }
  | { phase: 'exit-from-full'; to: FilmbaseScreenRect }
  | { phase: 'exit-shrink'; to: FilmbaseScreenRect };
/**
 * 判断是否运行在 iframe 内（如 Notion embed）。
 * 交叉源下访问 `window.top` 可能抛错，此时按 iframe 处理。
 *
 * @returns 嵌入为 true
 */
function detectEmbeddedInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * 将悬浮窗口尺寸限制在 `[min, vw-m]` × `[min, vh-m]`。
 *
 * @param w 目标宽度
 * @param h 目标高度
 */
function clampShellSizeToViewport(w: number, h: number, vw: number, vh: number): { w: number; h: number } {
  const m = FILMBASE_DESKTOP_LAUNCH_MARGIN_PX;
  const maxW = vw - m;
  const maxH = vh - m;
  return {
    w: Math.min(maxW, Math.max(FILMBASE_FLOATING_MIN_WIDTH_PX, w)),
    h: Math.min(maxH, Math.max(FILMBASE_FLOATING_MIN_HEIGHT_PX, h)),
  };
}

/**
 * 视口内默认悬浮窗口尺寸（与历史 1280×960 夹紧逻辑一致）。
 */
function getDefaultFloatingShellSize(vw: number, vh: number): { w: number; h: number } {
  const m = FILMBASE_DESKTOP_LAUNCH_MARGIN_PX;
  const prefW = Math.min(FILMBASE_DESKTOP_LAUNCH_PREF_WIDTH_PX, vw - m);
  const prefH = Math.min(FILMBASE_DESKTOP_LAUNCH_PREF_HEIGHT_PX, vh - m);
  return clampShellSizeToViewport(prefW, prefH, vw, vh);
}

/**
 * 钳制悬浮窗口中心点：允许部分拖出视口，但至少保留 {@link FILMBASE_FLOATING_DRAG_MIN_VISIBLE_X_PX}×{@link FILMBASE_FLOATING_DRAG_MIN_VISIBLE_Y_PX} 可见区域以便拖回。
 *
 * @param dx 相对视口水平中心的偏移 px
 * @param dy 相对视口垂直中心的偏移 px
 * @param shellW 当前窗口宽
 * @param shellH 当前窗口高
 */
function clampFilmbaseFloatingDragOffset(
  dx: number,
  dy: number,
  vw: number,
  vh: number,
  shellW: number,
  shellH: number,
): { x: number; y: number } {
  const halfW = shellW / 2;
  const halfH = shellH / 2;
  let cx = vw / 2 + dx;
  let cy = vh / 2 + dy;

  const cxMin = FILMBASE_FLOATING_DRAG_MIN_VISIBLE_X_PX - halfW;
  const cxMax = vw - FILMBASE_FLOATING_DRAG_MIN_VISIBLE_X_PX + halfW;
  const cyMin = FILMBASE_FLOATING_DRAG_MIN_VISIBLE_Y_PX - halfH;
  const cyMax = vh - FILMBASE_FLOATING_DRAG_MIN_VISIBLE_Y_PX + halfH;

  const cxLo = Math.min(cxMin, cxMax);
  const cxHi = Math.max(cxMin, cxMax);
  const cyLo = Math.min(cyMin, cyMax);
  const cyHi = Math.max(cyMin, cyMax);

  cx = Math.min(Math.max(cx, cxLo), cxHi);
  cy = Math.min(Math.max(cy, cyLo), cyHi);

  return { x: cx - vw / 2, y: cy - vh / 2 };
}

/** 外壳八向缩放手柄（四边 + 四角）。 */
type FilmbaseShellResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * 根据指针位移与固定锚点边计算缩放后的尺寸与拖拽偏移（非全屏悬浮窗）。
 *
 * @param edge 拖拽的手柄方向
 */
function applyFilmbaseShellResizeFromPointer(
  edge: FilmbaseShellResizeEdge,
  start: {
    startClientX: number;
    startClientY: number;
    startW: number;
    startH: number;
    originDragX: number;
    originDragY: number;
  },
  clientX: number,
  clientY: number,
  vw: number,
  vh: number,
): { w: number; h: number; dragX: number; dragY: number } {
  const dx = clientX - start.startClientX;
  const dy = clientY - start.startClientY;
  const startCx = vw / 2 + start.originDragX;
  const startCy = vh / 2 + start.originDragY;
  const startLeft = startCx - start.startW / 2;
  const startTop = startCy - start.startH / 2;
  const startRight = startCx + start.startW / 2;
  const startBottom = startCy + start.startH / 2;

  let rawW = start.startW;
  let rawH = start.startH;

  switch (edge) {
    case 'e':
      rawW = start.startW + dx;
      break;
    case 'w':
      rawW = start.startW - dx;
      break;
    case 's':
      rawH = start.startH + dy;
      break;
    case 'n':
      rawH = start.startH - dy;
      break;
    case 'se':
      rawW = start.startW + dx;
      rawH = start.startH + dy;
      break;
    case 'sw':
      rawW = start.startW - dx;
      rawH = start.startH + dy;
      break;
    case 'ne':
      rawW = start.startW + dx;
      rawH = start.startH - dy;
      break;
    case 'nw':
      rawW = start.startW - dx;
      rawH = start.startH - dy;
      break;
  }

  const { w: nextW, h: nextH } = clampShellSizeToViewport(rawW, rawH, vw, vh);

  let nextLeft = startLeft;
  let nextTop = startTop;

  switch (edge) {
    case 'e':
      nextLeft = startLeft;
      nextTop = startTop;
      break;
    case 'w':
      nextLeft = startRight - nextW;
      nextTop = startTop;
      break;
    case 's':
      nextLeft = startLeft;
      nextTop = startTop;
      break;
    case 'n':
      nextLeft = startLeft;
      nextTop = startBottom - nextH;
      break;
    case 'se':
      nextLeft = startLeft;
      nextTop = startTop;
      break;
    case 'sw':
      nextLeft = startRight - nextW;
      nextTop = startTop;
      break;
    case 'ne':
      nextLeft = startLeft;
      nextTop = startBottom - nextH;
      break;
    case 'nw':
      nextLeft = startRight - nextW;
      nextTop = startBottom - nextH;
      break;
  }

  const nextCx = nextLeft + nextW / 2;
  const nextCy = nextTop + nextH / 2;

  return {
    w: nextW,
    h: nextH,
    dragX: nextCx - vw / 2,
    dragY: nextCy - vh / 2,
  };
}

/** 非全屏外壳缩放手柄布局（边避开角区，角置于更高 z-index）。 */
const FILMBASE_SHELL_RESIZE_HANDLES: readonly {
  edge: FilmbaseShellResizeEdge;
  className: string;
  title: string;
}[] = [
  {
    edge: 'n',
    className:
      'filmbase-shell-resize-edge-n pointer-events-auto absolute inset-x-3 top-0 z-[194] h-2 cursor-ns-resize touch-none select-none',
    title: 'Resize height',
  },
  {
    edge: 's',
    className:
      'filmbase-shell-resize-edge-s pointer-events-auto absolute inset-x-3 bottom-0 z-[194] h-2 cursor-ns-resize touch-none select-none',
    title: 'Resize height',
  },
  {
    edge: 'e',
    className:
      'filmbase-shell-resize-edge-e pointer-events-auto absolute inset-y-3 right-[-6px] z-[194] w-2 cursor-ew-resize touch-none select-none',
    title: 'Resize width',
  },
  {
    edge: 'w',
    className:
      'filmbase-shell-resize-edge-w pointer-events-auto absolute inset-y-3 left-0 z-[194] w-2 cursor-ew-resize touch-none select-none',
    title: 'Resize width',
  },
  {
    edge: 'nw',
    className:
      'filmbase-shell-resize-corner-nw pointer-events-auto absolute left-0 top-0 z-[195] h-3 w-3 cursor-nwse-resize touch-none select-none',
    title: 'Resize window',
  },
  {
    edge: 'ne',
    className:
      'filmbase-shell-resize-corner-ne pointer-events-auto absolute right-0 top-0 z-[195] h-3 w-3 cursor-nesw-resize touch-none select-none',
    title: 'Resize window',
  },
  {
    edge: 'sw',
    className:
      'filmbase-shell-resize-corner-sw pointer-events-auto absolute bottom-0 left-0 z-[195] h-3 w-3 cursor-nesw-resize touch-none select-none',
    title: 'Resize window',
  },
  {
    edge: 'se',
    className:
      'filmbase-shell-resize-corner-se pointer-events-auto absolute bottom-0 right-0 z-[195] h-3 w-3 cursor-nwse-resize touch-none select-none opacity-70 hover:opacity-100',
    title: 'Resize window',
  },
];

/**
 * 非 CSS 全屏时居中挂载 Filmbase 窗口；全屏时不包裹，由 `filmbase-window-shell` 自身 `fixed` 铺满 iframe/浏览器视口。
 *
 * @param props.fullscreen 是否处于 `windowMode === 'fullscreen'`
 * @param props.shellSizePx 窗口像素尺寸（非全屏可调）
 */
function FilmbaseWindowShellMount({
  fullscreen,
  dragOffset,
  shellSizePx,
  children,
}: {
  fullscreen: boolean;
  dragOffset: { x: number; y: number };
  shellSizePx: { w: number; h: number };
  children: React.ReactNode;
}) {
  if (fullscreen) return <>{children}</>;
  return (
    <div
      className="filmbase-window-floating-mount pointer-events-none absolute left-1/2 top-1/2 z-[45] min-h-0 min-w-0 max-h-none max-w-none shrink-0"
      style={{
        width: shellSizePx.w,
        height: shellSizePx.h,
        maxWidth: shellSizePx.w,
        maxHeight: shellSizePx.h,
        transform: `translate(calc(-50% + ${dragOffset.x}px), calc(-50% + ${dragOffset.y}px))`,
      }}
    >
      {children}
    </div>
  );
}

type RestorePaintPhase = 'idle' | 'restore-pre' | 'restore-animate';

interface TrafficLightButtonProps {
  /** 无障碍可读标签 */
  label: string;
  defaultSrc: string;
  hoverSrc: string;
  pressedSrc: string;
  /** 禁用态专用 SVG（如全屏时 minimize）；提供时不叠加 opacity / 灰度。 */
  disabledSrc?: string;
  onClick: () => void;
  disabled?: boolean;
  groupHovered?: boolean;
}

/**
 * macOS 交通灯按钮：默认 / 悬停 / 按下三态 SVG，不影响布局占位（12×12）。
 */
function TrafficLightButton({
  label,
  defaultSrc,
  hoverSrc,
  pressedSrc,
  disabledSrc,
  onClick,
  disabled,
  groupHovered,
}: TrafficLightButtonProps) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const useDisabledAsset = Boolean(disabled && disabledSrc);
  const src = useDisabledAsset
    ? disabledSrc!
    : pressed
      ? pressedSrc
      : hovered || groupHovered
        ? hoverSrc
        : defaultSrc;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`relative flex h-3 w-3 shrink-0 cursor-default items-center justify-center rounded-full border-none bg-transparent p-0 disabled:cursor-default focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/50 ${
        useDisabledAsset ? 'disabled:opacity-100' : 'disabled:opacity-40'
      }`}
      onClick={onClick}
      onPointerEnter={() => {
        if (disabled) return;
        setHovered(true);
      }}
      onPointerLeave={(e) => {
        if (!e.buttons) setPressed(false);
        setHovered(false);
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary || disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setPressed(true);
      }}
      onPointerUp={(e) => {
        if (!e.isPrimary) return;
        setPressed(false);
      }}
      onPointerCancel={() => setPressed(false)}
    >
      <img
        draggable={false}
        src={src}
        alt=""
        width={12}
        height={12}
        className="pointer-events-none block h-3 w-3 select-none"
        decoding="async"
        aria-hidden
      />
    </button>
  );
}

interface DesktopFilmbaseRestoreButtonProps {
  onRestore: () => void;
  selectionState: 'idle' | 'active' | 'disabled';
  onSelectionStateChange: (state: 'idle' | 'active' | 'disabled') => void;
  /**
   * 仅在为 true 时接收指针事件（窗口置于前层时仍可挂载图标但不可点）。
   */
  interactive: boolean;
}

/**
 * 模拟桌面右上角 Filmbase 桌面项：图标默认/按下两态；点击后展示 macOS 风格选中描边与标签底色。
 *
 * @param props.onRestore 恢复主窗口回调
 * @param props.selectionState 当前桌面图标选中态
 * @param props.onSelectionStateChange 更新桌面图标选中态
 * @param props.interactive 是否可点击（关闭/最小化且非缩小动画、非恢复动画时为 true）
 */
function DesktopFilmbaseRestoreButton({
  onRestore,
  selectionState,
  onSelectionStateChange,
  interactive,
}: DesktopFilmbaseRestoreButtonProps) {
  const [pressed, setPressed] = useState(false);
  const selected = selectionState !== 'idle';

  /** Sequoia 桌面图标标签：系统字体栈 + 阴影提可读性。 */
  const desktopLabelStyle: React.CSSProperties = {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Arial, sans-serif',
    fontSize: 12,
    fontWeight: 700,
    color: selectionState === 'disabled' ? '#666666' : '#ffffff',
    textShadow: selected ? 'none' : '0 1px 3px rgba(0, 0, 0, 0.65)',
  };

  return (
    <button
      type="button"
      aria-hidden={!interactive}
      tabIndex={interactive ? undefined : -1}
      aria-label={interactive ? 'Restore Filmbase window' : undefined}
      title={interactive ? 'Restore Filmbase window' : undefined}
      className={`absolute right-6 top-6 z-[1] flex flex-col items-center gap-0.5 border-none bg-transparent p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/60 ${
        interactive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none cursor-default'
      }`}
      onClick={(e) => {
        e.stopPropagation();
        if (e.detail === 1) onSelectionStateChange('active');
      }}
      onDoubleClick={() => {
        onSelectionStateChange('disabled');
        onRestore();
      }}
      onPointerDown={(e) => {
        if (!e.isPrimary) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        if (selectionState !== 'disabled') onSelectionStateChange('active');
        setPressed(true);
      }}
      onPointerUp={(e) => {
        if (!e.isPrimary) return;
        setPressed(false);
      }}
      onPointerCancel={() => setPressed(false)}
    >
      <span
        className={`pointer-events-none block h-16 w-16 shrink-0 select-none rounded-sm ${
          selected ? 'outline outline-2 outline-offset-0 outline-white/35' : ''
        }`}
        aria-hidden
      >
        <img
          draggable={false}
          src={pressed ? DESKTOP_FILMBASE_ICON_PRESSED_SRC : DESKTOP_FILMBASE_ICON_SRC}
          alt=""
          width={64}
          height={64}
          className="block h-16 w-16 select-none"
          decoding="async"
        />
      </span>
      <span
        style={desktopLabelStyle}
        className={`pointer-events-none block translate-y-[2px] select-none whitespace-nowrap rounded-sm px-1 text-center leading-tight tracking-tight ${
          selectionState === 'disabled'
            ? 'bg-[#C2C2C2]'
            : selectionState === 'active'
              ? 'bg-[#0E5DCE]'
              : ''
        }`}
        aria-hidden
      >
        FilmBase.app
      </span>
    </button>
  );
}

export default function App() {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const trailerIframeRef = useRef<HTMLIFrameElement>(null);
  /** 卡片全屏海报 modal 内 file input；与主内容区内 scoped 上传面板互斥挂载，可安全共用 ref。 */
  const posterFileInputRef = useRef<HTMLInputElement>(null);
  /** 海报预览打开后将焦点移入 overlay，避免 Enter/Space 默认激活底层按钮导致重复 open/hero 闪回。 */
  const posterPreviewOverlayRef = useRef<HTMLDivElement>(null);
  const uiDisabledAudioRef = useRef<HTMLAudioElement | null>(null);
  const uiDisabledAudioLastPlayAtRef = useRef(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [windowMode, setWindowMode] = useState<WindowMode>(() => {
    if (typeof window === 'undefined') return 'open';
    return detectEmbeddedInIframe() ? 'fullscreen' : 'open';
  });
  const [desktopIconSelectionState, setDesktopIconSelectionState] = useState<
    'idle' | 'active' | 'disabled'
  >('idle');
  const windowModeRef = useRef(windowMode);
  windowModeRef.current = windowMode;
  const [lastWindowAction, setLastWindowAction] = useState<LastWindowAction>(null);
  const [minimizeAnimating, setMinimizeAnimating] = useState(false);
  const [restorePaintPhase, setRestorePaintPhase] = useState<RestorePaintPhase>('idle');
  const minimizeAnimatingRef = useRef(false);
  const restorePaintPhaseRef = useRef<RestorePaintPhase>('idle');
  /** 防止在双 `rAF` 尚未把 `minimizeAnimating` 置为 true 前重复触发缩小。 */
  const minimizeScheduleGuardRef = useRef(false);
  /** 非全屏居中窗口相对视口中心的拖拽偏移（px）。 */
  const [floatingWindowDragOffset, setFloatingWindowDragOffset] = useState({ x: 0, y: 0 });
  const floatingWindowDragOffsetRef = useRef(floatingWindowDragOffset);
  floatingWindowDragOffsetRef.current = floatingWindowDragOffset;

  /** 非全屏时悬浮外壳像素尺寸（可调，受视口与最小宽高约束）。 */
  const [floatingShellSizePx, setFloatingShellSizePx] = useState(() => {
    if (typeof window === 'undefined') {
      return { w: FILMBASE_DESKTOP_LAUNCH_PREF_WIDTH_PX, h: FILMBASE_DESKTOP_LAUNCH_PREF_HEIGHT_PX };
    }
    return getDefaultFloatingShellSize(window.innerWidth, window.innerHeight);
  });
  const floatingShellSizeRef = useRef(floatingShellSizePx);
  floatingShellSizeRef.current = floatingShellSizePx;
  const previousFloatingShellWidthRef = useRef<number | null>(null);

  /** CSS 全屏下悬停顶部 chrome 是否显示交通灯。 */
  const [fullscreenTrafficReveal, setFullscreenTrafficReveal] = useState(false);
  const [trafficLightsHovered, setTrafficLightsHovered] = useState(false);

  /** 外壳 `filmbase-window-shell`：全屏切换 FLIP、`getBoundingClientRect` 快照 */
  const filmbaseWindowShellRef = useRef<HTMLDivElement | null>(null);

  /** 模拟全屏进/出的几何动画（独立于 `windowMode`，退出阶段末尾再置回 `open`）。 */
  const [filmbaseFullscreenShellAnim, setFilmbaseFullscreenShellAnim] =
    useState<FilmbaseFullscreenShellAnim | null>(null);
  const filmbaseFullscreenShellAnimRef = useRef<FilmbaseFullscreenShellAnim | null>(null);
  useEffect(() => {
    filmbaseFullscreenShellAnimRef.current = filmbaseFullscreenShellAnim;
  }, [filmbaseFullscreenShellAnim]);

  /** 外壳八向缩放指针会话（固定锚点边 + 更新 `floatingShellSizePx` / `floatingWindowDragOffset`）。 */
  const shellResizeSessionRef = useRef<{
    edge: FilmbaseShellResizeEdge;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startW: number;
    startH: number;
    originDragX: number;
    originDragY: number;
    captureEl: HTMLDivElement;
  } | null>(null);

  /** 顶部 chrome 拖拽会话（指针 ID + 起始坐标与原点偏移）。 */
  const floatingChromeDragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [movies, setMovies] = useState<Movie[]>(() =>
    (readCachedPublicLibrary() ?? seedLibraryMovies()).map(withPublicPosterUrl),
  );
  /** 供 Add Movie 去重等逻辑读取最新 `movies`，避免闭包陈旧。 */
  const moviesRef = useRef<Movie[]>(movies);
  moviesRef.current = movies;

  const supabaseRef = useRef<ReturnType<typeof getSupabaseClient> | null>(null);
  const supabaseUidRef = useRef<string | null>(null);
  /** Supabase 片库引导只跑一次；reveal 计时每次挂载都会重新调度。 */
  const libraryBootstrapStartedRef = useRef(false);
  /**
   * Strict Mode 会重放启动 effect，并清掉第一次的 reveal 定时器。
   * 片库请求仍留在第一次闭包里。`revealed` / `pendingLive` 若各写各的，
   * 后一次 reveal 会一直停在缓存提示上，live 返回也清不掉。
   */
  const libraryStartupGateRef = useRef({
    revealed: false,
    pendingLive: null as Movie[] | null,
    pendingFailed: false,
  });
  const detailsRequestedRef = useRef(new Set<string>());

  const [searchQuery, setSearchQuery] = useState('');
  /** Preview 内跳转搜索词；与 Grid/List 的 `searchQuery` 分开，避免退出后片库仍被过滤。 */
  const [previewSearchQuery, setPreviewSearchQuery] = useState('');
  const [previewSearchDropdownOpen, setPreviewSearchDropdownOpen] = useState(false);
  const [previewSearchHighlight, setPreviewSearchHighlight] = useState(0);
  const previewSearchRootRef = useRef<HTMLDivElement>(null);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [selectedYears, setSelectedYears] = useState<string[]>([]);
  const [selectedRatings, setSelectedRatings] = useState<number[]>([]);
  const [hoveredYearIndex, setHoveredYearIndex] = useState<number | null>(null);
  const [isRecentlyAddedFilter, setIsRecentlyAddedFilter] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [posterSize, setPosterSize] = useState(GRID_POSTER_SIZE_MIN_PX);
  const [posterSizeLevels, setPosterSizeLevels] = useState<number[]>(() => [
    ...GRID_POSTER_SIZE_FALLBACK_LEVELS,
  ]);
  /** 海报尺寸自定义滑块：按下/拖动中为 true（列表模式下不用 pressed 图）。 */
  const [isPosterSizeSliderPressed, setIsPosterSizeSliderPressed] = useState(false);
  /** 海报预览 slider：0 = 铺满内容区（Fit/Fill），100 = 1:1 像素（100%）。 */
  const [previewSliderPercent, setPreviewSliderPercent] = useState(100);
  /** 宿主尺寸变化时递增，驱动预览布局 `useMemo` 重算。 */
  const [previewLayoutTick, setPreviewLayoutTick] = useState(0);
  /** 海报预览 Fit↔最大刻度 滑块：按下/拖动中为 true（禁用时不用 pressed 图）。 */
  const [isPreviewZoomSliderPressed, setIsPreviewZoomSliderPressed] = useState(false);
  const [isMoviesHydrated, setIsMoviesHydrated] = useState(false);
  const [posterSignFailedIds, setPosterSignFailedIds] = useState<ReadonlySet<string>>(() => new Set());
  const libraryLoadingAudioRef = useRef<HTMLAudioElement | null>(null);
  const startLibraryLoadingSound = useCallback(() => {
    const audio = libraryLoadingAudioRef.current ?? new Audio(LIBRARY_LOADING_SOUND_SRC);
    libraryLoadingAudioRef.current = audio;
    audio.loop = false;
    audio.volume = 0.28;
    if (audio.ended) audio.currentTime = 0;
    void audio.play().catch(() => {});
  }, []);
  const stopLibraryLoadingSound = useCallback(() => {
    const audio = libraryLoadingAudioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
  }, []);
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const trailerOpenGuardUntilRef = useRef(0);
  const [modalMode, setModalMode] = useState<'trailer' | 'poster'>('trailer');
  /** 海报预览内「Upload Poster」：仅覆盖 `mainPreviewHostRef`，不关闭预览。 */
  const [isScopedPosterUploadOpen, setIsScopedPosterUploadOpen] = useState(false);
  const [pendingPosterUrl, setPendingPosterUrl] = useState<string | null>(null);
  /** 预览 `<img>` 实际加载的 `currentSrc`（`posterUrl` 为空时的兜底）。 */
  const [previewPosterLiveSrc, setPreviewPosterLiveSrc] = useState('');
  const [pendingPosterFile, setPendingPosterFile] = useState<File | null>(null);
  const [posterUploadError, setPosterUploadError] = useState('');
  const [isPosterApplying, setIsPosterApplying] = useState(false);
  const [isPosterSyncing, setIsPosterSyncing] = useState(false);
  const [applyingDots, setApplyingDots] = useState<1 | 2 | 3>(1);
  const [isPosterPreviewOpen, setIsPosterPreviewOpen] = useState(false);
  /** 全屏海报预览：整片元数据（仅用于右侧面板与海报 URL）。 */
  const [posterPreviewMovie, setPosterPreviewMovie] = useState<Movie | null>(null);
  /**
   * Preview 表面内的 trailer 播放。不另开 trailer overlay，避免两个模态叠在一起。
   */
  const [isPreviewTrailerPlaying, setIsPreviewTrailerPlaying] = useState(false);
  /** Preview 内 VHS 3D 舞台。Esc / Back 先退回大图，不直接关 Preview。 */
  const [isVhs3dOpen, setIsVhs3dOpen] = useState(false);
  /** 海报预览 Info Mode：叠层展示剧情/职员等，关闭预览时复位。 */
  const [isInfoMode, setIsInfoMode] = useState(false);
  /** Info Mode 内 Film DNA 全屏叠层（无缓存；每次点击重新请求 Edge Function）。 */
  const [isFilmDnaOpen, setIsFilmDnaOpen] = useState(false);
  const [isFilmDnaExiting, setIsFilmDnaExiting] = useState(false);
  const [filmDnaEnterScale, setFilmDnaEnterScale] = useState(5);
  const [dnaExitHeroGeometry, setDnaExitHeroGeometry] =
    useState<PreviewSourceHeroGeometry | null>(null);
  const [dnaExitHeroRun, setDnaExitHeroRun] = useState(false);
  /**
   * Preview 返回 Library 的收缩 FLIP：从当前 Fit 海报矩形收缩回库内卡片位置。
   * 与 enter / Film DNA exit 同一 frame-local 模式（element 持有 target 小矩形，
   * 初始反向 transform 置于大矩形，run 后过渡到 none 收缩到卡片）。仅 back 图标触发。
   */
  const [previewExitHeroGeometry, setPreviewExitHeroGeometry] =
    useState<PreviewSourceHeroGeometry | null>(null);
  const [previewExitHeroRun, setPreviewExitHeroRun] = useState(false);
  const previewExitFinishOnceRef = useRef(false);
  const [filmDnaStatus, setFilmDnaStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [filmDnaTree, setFilmDnaTree] = useState<FilmDnaTree | null>(null);
  const [filmDnaError, setFilmDnaError] = useState('');
  const filmDnaAbortRef = useRef<AbortController | null>(null);
  const bgDnaInFlightRef = useRef<Set<string>>(new Set());
  const filmDnaExitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 'open' = 首次进入 Film DNA；'jump' = 由子节点「Jump Here」跳转。仅影响加载文案与中心节点是否做 morph 入场。 */
  const [filmDnaLoadingReason, setFilmDnaLoadingReason] = useState<'open' | 'jump'>('open');
  /** 「Jump Here」点击后、子节点移动到中心的过渡进行中（移动结束前不进入 loading）。 */
  const [isFilmDnaJumpAnimating, setIsFilmDnaJumpAnimating] = useState(false);
  /** 跳转目标库影片，在移动动画期间暂存，移动完成时作为新中心载入。 */
  const pendingJumpMovieRef = useRef<Movie | null>(null);
  /** 从卡片打开预览时：容器内 fade+scale 入场（非共享元素飞线）。 */
  const [isPosterPreviewEnterAnimating, setIsPosterPreviewEnterAnimating] = useState(false);
  /** 入场 CSS transition 是否已启动（双 rAF 后置 true）。 */
  const [posterPreviewEnterRun, setPosterPreviewEnterRun] = useState(false);
  const posterPreviewEnterFinishOnceRef = useRef(false);
  const [previewSourceHeroRequest, setPreviewSourceHeroRequest] =
    useState<PreviewSourceHeroRequest | null>(null);
  const [previewSourceHeroGeometry, setPreviewSourceHeroGeometry] =
    useState<PreviewSourceHeroGeometry | null>(null);
  const [activePreviewSourceKey, setActivePreviewSourceKey] =
    useState<string | null>(null);
  const [previewNaturalSize, setPreviewNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPreviewDragging, setIsPreviewDragging] = useState(false);
  const previewDragRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
  });
  /** 指针是否在海报预览 `img` 上（用于 Z 键仅在图上生效）。 */
  const previewPointerOverImgRef = useRef(false);
  /** 主内容滚动区（海报预览 overlay 仅覆盖此区域，用于量测可用宽高）。 */
  const mainPreviewHostRef = useRef<HTMLDivElement>(null);
  const previewToolbarRef = useRef<HTMLDivElement>(null);
  const previewToolbarLeftRef = useRef<HTMLDivElement>(null);
  const previewToolbarRightRef = useRef<HTMLDivElement>(null);
  const previewToolbarFullLabelMeasureRef = useRef<HTMLSpanElement>(null);
  const previewToolbarHintMeasureRef = useRef<HTMLSpanElement>(null);
  const [previewToolbarMetrics, setPreviewToolbarMetrics] = useState<{
    toolbarW: number;
    leftSafe: number;
    rightSafe: number;
    fullTextW: number;
  } | null>(null);
  /** Preview 海报实际定位框；hero 的 source / target 均换算到此框的本地坐标。 */
  const posterPreviewFrameRef = useRef<HTMLDivElement>(null);
  /** Preview 海报 `img` 本体；返回 Library 收缩 FLIP 时量测其当前屏幕矩形为 source。 */
  const previewPosterImgRef = useRef<HTMLImageElement>(null);
  /** Film DNA 中心节点 div — 退出 FLIP 时用于捕获 source rect。 */
  const dnaCenterNodeRef = useRef<HTMLDivElement>(null);
  /** 供 pointer 拖拽时读取最新布局（避免闭包陈旧）。 */
  const posterPreviewLayoutRef = useRef<{
    maxW: number;
    maxH: number;
    nw: number;
    nh: number;
    sFill: number;
    effectiveFitScale: number;
    s: number;
    sCap: number;
    dispW: number;
    dispH: number;
    needsPan: boolean;
  } | null>(null);
  /** Fit / Fit Width 百分数，供 Z 与点击早于部分 useMemo 处读取。 */
  const previewSliderRangeRef = useRef({ fitPct: 100, fitWidthPct: 100 });
  /** 滑块无可调区间时 Z 不生效（与 `previewSliderMaxPercent <= previewSliderMinPercent` 同步）。 */
  const previewSliderInteractionLockedRef = useRef(false);
  /** 供 Z 键读取当前滑块百分数（避免 effect 闭包陈旧）。 */
  const previewSliderPercentRef = useRef(100);
  const [sortMode, setSortMode] = useState<'title-asc' | 'title-desc' | 'duration-desc' | 'duration-asc' | 'imdb-asc' | 'imdb-desc' | 'rt-asc' | 'rt-desc' | 'personal-asc' | 'personal-desc'>('title-asc');
  const [isSortDropdownOpen, setIsSortDropdownOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  /** 编辑库模式下「删除影片」二次确认弹窗当前选中的条目（与 Add / Edit Trailer 同宿主、同遮罩规范）。 */
  const [deleteMovieConfirm, setDeleteMovieConfirm] = useState<Movie | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [newMovieTitle, setNewMovieTitle] = useState('');
  const [newMovieUrl, setNewMovieUrl] = useState('');
  const [isImdbEntered, setIsImdbEntered] = useState(false);
  /** Add Movie：IMDb URL 区默认折叠，点击「Use IMDb URL instead」后展开至 Trailer 输入之上。 */
  const [isAddMovieImdbSectionExpanded, setIsAddMovieImdbSectionExpanded] = useState(false);
  const [newMovieTrailerUrl, setNewMovieTrailerUrl] = useState('');
  const [addError, setAddError] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  /** Add Movie 在线标题搜索：`search-movies` 返回且含 `imdbId` 的候选。 */
  const [addMovieSearchHits, setAddMovieSearchHits] = useState<Array<MovieSearchHit & { imdbId: string }>>([]);
  const [addMovieSearchLoading, setAddMovieSearchLoading] = useState(false);
  const [addMovieSearchError, setAddMovieSearchError] = useState('');
  /** 用户按 Esc 后暂隐藏建议下拉，直至查询变化。 */
  const [addMovieSuggestionsDismissed, setAddMovieSuggestionsDismissed] = useState(false);
  /** 键盘导航时当前高亮的建议索引（`-1` 表示无）。 */
  const [addMovieActiveSuggestionIndex, setAddMovieActiveSuggestionIndex] = useState(-1);
  const addMovieSearchSeqRef = useRef(0);
  /** 建议下拉滚动容器与各行节点：键盘导航时滚动保持高亮行可见。 */
  const addMovieSuggestionListRef = useRef<HTMLDivElement | null>(null);
  const addMovieSuggestionRowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  /** 仅键盘（ArrowUp/ArrowDown）引起的高亮变化才滚动；hover 不触发。 */
  const addMovieSuggestionKeyboardNavRef = useRef(false);
  useEffect(() => {
    if (!addMovieSuggestionKeyboardNavRef.current) return;
    addMovieSuggestionKeyboardNavRef.current = false;
    if (addMovieActiveSuggestionIndex < 0) return;
    const list = addMovieSuggestionListRef.current;
    const row = addMovieSuggestionRowRefs.current[addMovieActiveSuggestionIndex];
    if (!list || !row) return;
    // 只调整下拉容器自身的 scrollTop，避免 scrollIntoView 连带滚动外层 modal。
    const rowTop = row.offsetTop;
    const rowBottom = rowTop + row.offsetHeight;
    if (rowTop < list.scrollTop) {
      list.scrollTop = rowTop;
    } else if (rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = rowBottom - list.clientHeight;
    }
  }, [addMovieActiveSuggestionIndex]);
  /** Add Movie modal「Search by title」输入框：打开 modal 时自动聚焦。 */
  const addMovieTitleSearchInputRef = useRef<HTMLInputElement>(null);
  /** Add Movie：展开 IMDb URL 区后聚焦。 */
  const addMovieImdbUrlInputRef = useRef<HTMLInputElement>(null);
  /** 主片库纵向滚动容器（网格/列表共用），用于 `scrollIntoView` 的滚动祖先与可见区判断。 */
  const mainLibraryScrollRef = useRef<HTMLDivElement>(null);
  /** 与 Grid probe 同源的内容区宽度（px）；loading 期间随 ResizeObserver 更新。 */
  const [libraryGridContentWidthPx, setLibraryGridContentWidthPx] = useState(0);
  const [libraryGridTrackMarginLeftPx, setLibraryGridTrackMarginLeftPx] = useState(0);
  const [loadingWallHostHeightPx, setLoadingWallHostHeightPx] = useState(0);
  const [loadingWallPosters, setLoadingWallPosters] = useState<LibraryLoadingWallPoster[]>([]);
  const loadingWallShuffleKeyRef = useRef<string | null>(null);
  const loadingWallRoundSignStartedRef = useRef(false);
  const [loadingWallManifestPool, setLoadingWallManifestPool] = useState<LoadingWallManifestItem[] | null>(null);
  const [loadingWallManifestFailed, setLoadingWallManifestFailed] = useState(false);
  /** 本次 loading 冻住的 All Films 计数；片库到达前的 seed / 缓存数。 */
  const loadingSidebarAllFilmsCountRef = useRef<SidebarAllFilmsCountState | null>(null);
  const holdStartupReveal = false;
  const holdStartupRevealRef = useRef(false);
  /** 固定 3s 后进片库；不再因 debug 标志暂停（避免长期卡在 loading 墙）。 */
  const isLoadingWallDebugPaused = false;
  const pauseLibraryStartupRevealRef = useRef<(() => void) | null>(null);
  const resumeLibraryStartupRevealRef = useRef<(() => void) | null>(null);
  const forceRevealLibraryRef = useRef<(() => void) | null>(null);
  const { settings: loadingPosterGlowSettings, cssVars: loadingPosterGlowCssVars } =
    useLoadingPosterGlowSettings();
  /** Poster View 实际网格宽度，用于只暴露会改变 CSS Grid 布局的海报尺寸刻度。 */
  const posterGridRef = useRef<HTMLDivElement>(null);
  const libraryGridProbeRef = useRef<HTMLDivElement>(null);
  const posterSizeUserAdjustedRef = useRef(false);
  const posterSizeSyncedGridWidthRef = useRef<number | null>(null);
  const [listScrollbarMetrics, setListScrollbarMetrics] = useState({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
  });
  const [isListScrollbarHovered, setIsListScrollbarHovered] = useState(false);
  const [isListScrollbarDragging, setIsListScrollbarDragging] = useState(false);
  const listScrollbarDragRef = useRef<{
    pointerId: number;
    startClientY: number;
    startScrollTop: number;
    maxScrollTop: number;
    thumbTravel: number;
  } | null>(null);
  const listScrollbarDragCleanupRef = useRef<(() => void) | null>(null);
  const syncListScrollbarMetrics = useCallback((container: HTMLDivElement | null) => {
    if (!container) return;
    const next = {
      scrollTop: container.scrollTop,
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
    };
    setListScrollbarMetrics((current) =>
      current.scrollTop === next.scrollTop &&
      current.scrollHeight === next.scrollHeight &&
      current.clientHeight === next.clientHeight
        ? current
        : next,
    );
  }, []);
  /** 片库中每部影片根节点（网格卡片 / 列表行）`movie.id → HTMLElement`。 */
  const movieLibraryItemElsRef = useRef<Map<string, HTMLElement>>(new Map());
  /**
   * 新增影片写入 `movies` 后：在下一帧布局中滚动到该片。
   * 成功添加后写入 id，`useLayoutEffect` 消费后置 `null`。
   */
  const [pendingScrollMovieId, setPendingScrollMovieId] = useState<string | null>(null);
  /**
   * Poster ↔ List 切换时待恢复的锚点影片 id；在 `setViewMode` 前写入，`useLayoutEffect` 消费。
   */
  const pendingViewSwitchScrollMovieIdRef = useRef<string | null>(null);

  /** 注册/卸载片库条目 DOM，供新增后滚动定位。 */
  const registerMovieLibraryItemEl = useCallback((movieId: string, el: HTMLElement | null) => {
    const map = movieLibraryItemElsRef.current;
    if (el) map.set(movieId, el);
    else map.delete(movieId);
  }, []);

  useEffect(() => {
    minimizeAnimatingRef.current = minimizeAnimating;
  }, [minimizeAnimating]);

  useEffect(() => {
    restorePaintPhaseRef.current = restorePaintPhase;
  }, [restorePaintPhase]);

  /** 交通灯缩小动画调度：双 `requestAnimationFrame` 确保首帧仍为展开态，下一帧再过渡到 Dock；`minimizeScheduleGuardRef` 防抖重复调度。 */
  const scheduleFilmbaseMinimizeAnimation = useCallback(() => {
    if (minimizeScheduleGuardRef.current) return;
    minimizeScheduleGuardRef.current = true;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        minimizeScheduleGuardRef.current = false;
        setMinimizeAnimating(true);
      });
    });
  }, []);

  const handleTrafficClose = useCallback(() => {
    if (windowMode === 'closed' || windowMode === 'minimized') return;
    if (minimizeAnimating || restorePaintPhase !== 'idle') return;
    minimizeScheduleGuardRef.current = false;
    setLastWindowAction('close');
    setMinimizeAnimating(false);
    setRestorePaintPhase('idle');
    setFilmbaseFullscreenShellAnim(null);
    setWindowMode('closed');
  }, [windowMode, minimizeAnimating, restorePaintPhase]);

  const handleTrafficMinimize = useCallback(() => {
    if (windowMode !== 'open') return;
    if (minimizeAnimating || restorePaintPhase !== 'idle') return;
    setLastWindowAction('minimize');
    scheduleFilmbaseMinimizeAnimation();
  }, [windowMode, minimizeAnimating, restorePaintPhase, scheduleFilmbaseMinimizeAnimation]);

  const handleTrafficFullscreen = useCallback(() => {
    if (filmbaseFullscreenShellAnimRef.current !== null) return;
    if (windowModeRef.current === 'closed' || windowModeRef.current === 'minimized') return;
    if (minimizeAnimating || restorePaintPhase !== 'idle') return;

    if (windowModeRef.current === 'fullscreen') {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sz = floatingShellSizeRef.current;
      const dx = floatingWindowDragOffsetRef.current;
      const to = floatingShellViewportRectFromDragCentroid(vw, vh, sz.w, sz.h, dx);
      setFilmbaseFullscreenShellAnim({ phase: 'exit-from-full', to });
      return;
    }

    const el = filmbaseWindowShellRef.current;
    const r = el?.getBoundingClientRect();
    if (r && r.width > 56 && r.height > 56) {
      setFilmbaseFullscreenShellAnim({
        phase: 'enter-snap',
        rect: filmbaseScreenRectFromDOMRect(r),
      });
    }
    setWindowMode('fullscreen');
  }, [minimizeAnimating, restorePaintPhase]);

  /**
   * 从模拟桌面恢复主窗口：`close` 为瞬时显示；`minimize` 走 Dock 反向缩放动画。
   */
  const handleDesktopRestoreFilmbase = useCallback(() => {
    if (!isMoviesHydrated) startLibraryLoadingSound();

    if (windowMode === 'closed') {
      minimizeScheduleGuardRef.current = false;
      setWindowMode('open');
      setLastWindowAction(null);
      setMinimizeAnimating(false);
      setRestorePaintPhase('idle');
      return;
    }
    if (windowMode === 'minimized') {
      minimizeScheduleGuardRef.current = false;
      setMinimizeAnimating(false);
      setRestorePaintPhase('restore-pre');
    }
  }, [isMoviesHydrated, startLibraryLoadingSound, windowMode]);

  /**
   * Filmbase 外壳过渡结束：`transform` 收口缩小 → `minimized`；收口展开 → `open`；
   * 几何属性收口模拟全屏进/出 FLIP。
   *
   * @param e `transitionend`
   */
  const handleFilmbaseShellTransitionEnd = useCallback((e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const pn = e.propertyName;

    const fs = filmbaseFullscreenShellAnimRef.current;
    if (fs?.phase === 'enter-expand') {
      if (pn !== 'width' && pn !== 'border-radius') return;
      setFilmbaseFullscreenShellAnim(null);
      return;
    }
    if (fs?.phase === 'exit-shrink') {
      if (pn !== 'width' && pn !== 'border-radius') return;
      setFilmbaseFullscreenShellAnim(null);
      setWindowMode('open');
      return;
    }

    if (pn !== 'transform') return;

    if (minimizeAnimatingRef.current) {
      setMinimizeAnimating(false);
      setWindowMode('minimized');
      return;
    }

    if (restorePaintPhaseRef.current === 'restore-animate') {
      setRestorePaintPhase('idle');
      setWindowMode('open');
      setLastWindowAction(null);
    }
  }, []);

  /** 模拟全屏 FLIP：`enter-snap` / `exit-from-full` → 下一帧切换到带 `transition` 的几何相位。 */
  useLayoutEffect(() => {
    const anim = filmbaseFullscreenShellAnim;
    if (!anim || anim.phase !== 'enter-snap' && anim.phase !== 'exit-from-full') return;

    let cancelled = false;
    let innerId = 0;
    const outerId = window.requestAnimationFrame(() => {
      innerId = window.requestAnimationFrame(() => {
        if (cancelled) return;
        if (anim.phase === 'enter-snap') {
          setFilmbaseFullscreenShellAnim({ phase: 'enter-expand' });
          return;
        }
        setFilmbaseFullscreenShellAnim({ phase: 'exit-shrink', to: anim.to });
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outerId);
      if (innerId) window.cancelAnimationFrame(innerId);
    };
  }, [filmbaseFullscreenShellAnim]);

  /**
   * 从顶部 chrome 拖拽浮动窗口（仅 `open` 且非 CSS 全屏）。
   *
   * @param e `pointerdown`
   */
  const handleFilmbaseChromeDragPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    if (windowModeRef.current !== 'open') return;
    if (minimizeAnimatingRef.current || restorePaintPhaseRef.current !== 'idle') return;
    e.preventDefault();
    e.stopPropagation();
    floatingChromeDragSessionRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: floatingWindowDragOffsetRef.current.x,
      originY: floatingWindowDragOffsetRef.current.y,
    };

    const move = (ev: PointerEvent) => {
      const s = floatingChromeDragSessionRef.current;
      if (!s || ev.pointerId !== s.pointerId) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nx = s.originX + (ev.clientX - s.startClientX);
      const ny = s.originY + (ev.clientY - s.startClientY);
      setFloatingWindowDragOffset(
        clampFilmbaseFloatingDragOffset(
          nx,
          ny,
          vw,
          vh,
          floatingShellSizeRef.current.w,
          floatingShellSizeRef.current.h,
        ),
      );
    };

    const end = (ev: PointerEvent) => {
      const s = floatingChromeDragSessionRef.current;
      if (!s || ev.pointerId !== s.pointerId) return;
      floatingChromeDragSessionRef.current = null;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setFloatingWindowDragOffset((prev) =>
        clampFilmbaseFloatingDragOffset(
          prev.x,
          prev.y,
          vw,
          vh,
          floatingShellSizeRef.current.w,
          floatingShellSizeRef.current.h,
        ),
      );
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }, []);

  /**
   * 开始外壳缩放指针会话（四边或四角）。
   *
   * @param e `pointerdown`
   * @param edge 拖拽的手柄方向
   */
  const beginFloatingShellResizeSession = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, edge: FilmbaseShellResizeEdge) => {
      if (!e.isPrimary) return;
      if (windowModeRef.current !== 'open') return;
      if (detectEmbeddedInIframe()) return;
      if (minimizeAnimatingRef.current || restorePaintPhaseRef.current !== 'idle') return;
      e.preventDefault();
      e.stopPropagation();
      const startW = floatingShellSizeRef.current.w;
      const startH = floatingShellSizeRef.current.h;
      shellResizeSessionRef.current = {
        edge,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startW,
        startH,
        originDragX: floatingWindowDragOffsetRef.current.x,
        originDragY: floatingWindowDragOffsetRef.current.y,
        captureEl: e.currentTarget as HTMLDivElement,
      };
      (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);

      const move = (ev: PointerEvent) => {
        const s = shellResizeSessionRef.current;
        if (!s || ev.pointerId !== s.pointerId) return;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const resized = applyFilmbaseShellResizeFromPointer(
          s.edge,
          s,
          ev.clientX,
          ev.clientY,
          vw,
          vh,
        );
        setFloatingShellSizePx({ w: resized.w, h: resized.h });
        setFloatingWindowDragOffset(
          clampFilmbaseFloatingDragOffset(resized.dragX, resized.dragY, vw, vh, resized.w, resized.h),
        );
        setPreviewLayoutTick((t) => t + 1);
      };

      const end = (ev: PointerEvent) => {
        const s = shellResizeSessionRef.current;
        if (!s || ev.pointerId !== s.pointerId) return;
        shellResizeSessionRef.current = null;
        try {
          s.captureEl.releasePointerCapture(ev.pointerId);
        } catch {
          /* Pointer 可能已释放 */
        }
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        setFloatingWindowDragOffset((prev) =>
          clampFilmbaseFloatingDragOffset(
            prev.x,
            prev.y,
            vw,
            vh,
            floatingShellSizeRef.current.w,
            floatingShellSizeRef.current.h,
          ),
        );
        setPreviewLayoutTick((t) => t + 1);
      };

      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },
    [],
  );

  /** 浏览器视口尺寸（用于在仅视口变化、外壳宽高不变时重新钳制拖拽偏移）。 */
  const [desktopViewportPx, setDesktopViewportPx] = useState(() => {
    if (typeof window === 'undefined') return { w: 1920, h: 1080 };
    return { w: window.innerWidth, h: window.innerHeight };
  });

  useEffect(() => {
    if (windowMode !== 'fullscreen') setFullscreenTrafficReveal(false);
  }, [windowMode]);

  /** 浏览器视口变化：夹紧外壳尺寸，避免超出桌面可用区域。 */
  useEffect(() => {
    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setDesktopViewportPx({ w: vw, h: vh });
      setFloatingShellSizePx((prev) => clampShellSizeToViewport(prev.w, prev.h, vw, vh));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /** 外壳尺寸或视口变化后，用当前宽高重新钳制拖拽偏移。 */
  useEffect(() => {
    const vw = desktopViewportPx.w;
    const vh = desktopViewportPx.h;
    setFloatingWindowDragOffset((prev) =>
      clampFilmbaseFloatingDragOffset(
        prev.x,
        prev.y,
        vw,
        vh,
        floatingShellSizePx.w,
        floatingShellSizePx.h,
      ),
    );
  }, [desktopViewportPx.w, desktopViewportPx.h, floatingShellSizePx.w, floatingShellSizePx.h]);

  /** 悬浮外壳宽高变化时同步失效预览 host 测量，避免仅依赖 `window` `resize`。 */
  useLayoutEffect(() => {
    setPreviewLayoutTick((t) => t + 1);
  }, [floatingShellSizePx.w, floatingShellSizePx.h]);

  /** 非全屏首次以小窗口打开，或宽度向下跨过阈值时自动折叠侧栏。 */
  useEffect(() => {
    const previousWidth = previousFloatingShellWidthRef.current;
    previousFloatingShellWidthRef.current = floatingShellSizePx.w;
    if (windowMode !== 'open') return;
    const crossedCollapseThreshold =
      previousWidth !== null &&
      previousWidth > FILMBASE_SIDEBAR_AUTO_COLLAPSE_AT_WIDTH_PX &&
      floatingShellSizePx.w <= FILMBASE_SIDEBAR_AUTO_COLLAPSE_AT_WIDTH_PX;
    if (
      (previousWidth === null &&
        floatingShellSizePx.w <= FILMBASE_SIDEBAR_AUTO_COLLAPSE_AT_WIDTH_PX) ||
      crossedCollapseThreshold
    ) {
      setIsSidebarOpen(false);
    }
  }, [windowMode, floatingShellSizePx.w]);

  useLayoutEffect(() => {
    if (restorePaintPhase !== 'restore-pre') return;
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => setRestorePaintPhase('restore-animate'));
    });
    return () => cancelAnimationFrame(id);
  }, [restorePaintPhase]);

  /**
   * 遮罩关闭手势：仅当指针在遮罩层本身按下并松开（`target === currentTarget`），
   * 避免从面板内拖选文本后在外围松手误触关闭。
   */
  const addMovieBackdropCloseArmedRef = useRef(false);
  const editTrailerBackdropCloseArmedRef = useRef(false);
  const deleteMovieBackdropCloseArmedRef = useRef(false);
  /** 预告片浮层「Edit Trailer URL」弹窗：仅打开/关闭，与 `selectedMovie` 当前 `trailerUrl` 关联。 */
  const [isEditTrailerModalOpen, setIsEditTrailerModalOpen] = useState(false);
  const [editTrailerUrlInput, setEditTrailerUrlInput] = useState('');
  const [editTrailerError, setEditTrailerError] = useState('');
  const [isEditingTrailer, setIsEditingTrailer] = useState(false);
  /**
   * 全局共享公共片单写操作（删除 / 评分 / 海报 / 预告片 / 新增）失败时的可见错误。
   * 用一个轻量的 fixed 顶部小 toast 展示，避免破坏列表 / 详情布局。
   */
  const [libraryActionError, setLibraryActionError] = useState<string | null>(null);
  useEffect(() => {
    if (!libraryActionError) return;
    const t = window.setTimeout(() => setLibraryActionError(null), 6000);
    return () => window.clearTimeout(t);
  }, [libraryActionError]);
  const [expandedSections, setExpandedSections] = useState({
    genre: true,
    year: true,
    ratings: true
  });

  /** 全局 `pointerup` / `pointercancel` 结束海报尺寸滑块按下态。 */
  useEffect(() => {
    if (!isPosterSizeSliderPressed) return;
    const end = () => setIsPosterSizeSliderPressed(false);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [isPosterSizeSliderPressed]);

  /** 全局 `pointerup` / `pointercancel` 结束预览缩放滑块按下态。 */
  useEffect(() => {
    if (!isPreviewZoomSliderPressed) return;
    const end = () => setIsPreviewZoomSliderPressed(false);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, [isPreviewZoomSliderPressed]);

  /** 挂载时将 `posterSize` 夹在 `[min,max]`，避免历史默认或持久化值低于当前 `GRID_POSTER_SIZE_MIN_PX`。 */
  useLayoutEffect(() => {
    setPosterSize((p) => clampPosterSizePx(p));
  }, []);

  /** 编辑库模式：`Esc` 退出编辑（其它浮层已占 ESC 时跳过）。 */
  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isPosterPreviewOpen) return;
      if (selectedMovie && modalMode === 'trailer') return;
      if (selectedMovie && modalMode === 'poster') return;
      if (deleteMovieConfirm) return;
      if (isAddModalOpen) return;
      if (isEditTrailerModalOpen) return;
      if (isSortDropdownOpen) return;
      e.preventDefault();
      setIsEditing(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isEditing,
    deleteMovieConfirm,
    isPosterPreviewOpen,
    selectedMovie,
    modalMode,
    isAddModalOpen,
    isEditTrailerModalOpen,
    isSortDropdownOpen,
  ]);

  /** 删除确认弹窗：`Esc` 关闭（不删片）。 */
  useEffect(() => {
    if (!deleteMovieConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setDeleteMovieConfirm(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteMovieConfirm]);

  useEffect(() => {
    const libraryLoadStartedAt = performance.now();
    let unsubscribeRealtime: (() => void) | null = null;
    const gate = libraryStartupGateRef.current;

    const revealLibrary = () => {
      if (gate.revealed) return;
      gate.revealed = true;
      const frame = nextHydrationFrame({
        elapsedMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
        budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
        liveMovies: gate.pendingLive,
        loadFailed: gate.pendingFailed,
        cachedMovies: readCachedPublicLibrary(),
        seedMovies: seedLibraryMovies(),
      });
      if (gate.pendingLive && gate.pendingLive.length > 0 && frame.movies) {
        const sorted = sortMoviesForInitialDisplay(frame.movies);
        setMovies(sorted);
        writeCachedPublicLibrary(sorted);
      } else {
        if (frame.movies) setMovies(frame.movies);
        if (gate.pendingFailed) setLibraryActionError('Could not connect to shared library.');
      }
      // #region agent log
      fetch('http://127.0.0.1:7913/ingest/e5cd787e-53b7-4053-bd9e-16e1a48d76c8',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'7f6b38'},body:JSON.stringify({sessionId:'7f6b38',hypothesisId:'A',location:'App.tsx:revealLibrary',message:'library reveal decision',data:{pendingLive:gate.pendingLive?.length??null,pendingFailed:gate.pendingFailed,cache:readCachedPublicLibrary()?.length??0,seed:seedLibraryMovies().length,frameCount:frame.movies?.length??null,notice:frame.notice,tookLive:Boolean(gate.pendingLive&&gate.pendingLive.length>0&&frame.movies)},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      const hydrateElapsedMs = performance.now() - libraryLoadStartedAt;
      console.info(
        `[Library] Hydrated after ${hydrateElapsedMs.toFixed(0)} ms (budget ${LIBRARY_STARTUP_BLOCK_BUDGET_MS} ms).`,
      );
      performance.mark('filmbase-library-hydrated');
      setViewMode('grid');
      setIsMoviesHydrated(true);
    };

    let revealRemainingMs = LIBRARY_STARTUP_BLOCK_BUDGET_MS;
    let revealTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let revealDeadlineAt: number | null = null;

    const scheduleRevealTimeout = () => {
      if (gate.revealed) return;
      if (revealTimeoutId != null) return;
      revealDeadlineAt = performance.now();
      revealTimeoutId = window.setTimeout(() => {
        revealTimeoutId = null;
        revealDeadlineAt = null;
        revealLibrary();
      }, revealRemainingMs);
    };

    pauseLibraryStartupRevealRef.current = () => {
      if (revealTimeoutId == null || revealDeadlineAt == null) return;
      const elapsed = performance.now() - revealDeadlineAt;
      revealRemainingMs = Math.max(0, revealRemainingMs - elapsed);
      window.clearTimeout(revealTimeoutId);
      revealTimeoutId = null;
      revealDeadlineAt = null;
    };

    resumeLibraryStartupRevealRef.current = () => {
      if (holdStartupRevealRef.current) return;
      if (gate.revealed || revealRemainingMs <= 0) {
        if (!gate.revealed && revealRemainingMs <= 0) revealLibrary();
        return;
      }
      scheduleRevealTimeout();
    };

    forceRevealLibraryRef.current = revealLibrary;

    if (!holdStartupRevealRef.current) {
      scheduleRevealTimeout();
    }

    if (!libraryBootstrapStartedRef.current) {
      libraryBootstrapStartedRef.current = true;

    void (async () => {
      const supabase = getSupabaseClient();
      supabaseRef.current = supabase;

      void prefetchLoadingWallManifestPool()
        .then((pool) => {
          setLoadingWallManifestFailed(false);
          setLoadingWallManifestPool(pool);
        })
        .catch((error) => {
          console.warn('Loading wall manifest unavailable; falling back to posterUrl.', error);
          setLoadingWallManifestPool(null);
          setLoadingWallManifestFailed(true);
        });

      /**
       * 片库查询不依赖匿名登录。迁移仍要 uid，放到图片请求之后，不挡加载墙。
       * 加载页固定停 3 秒；迁移或片单先完成也不会提前关掉它。
       */
      const applyPublicMovies = (publicMovies: Movie[]) => {
        gate.pendingLive = publicMovies;
        if (publicMovies.length > 0) {
          const sorted = sortMoviesForInitialDisplay(publicMovies).map(withPublicPosterUrl);
          writeCachedPublicLibrary(sorted);
          setMovies(sorted);
        } else if (gate.revealed) {
          setLibraryActionError('Could not load shared library; showing local fallback.');
        }
        console.info(
          `[Library] Loaded ${publicMovies.length} movies in ${(
            performance.now() - libraryLoadStartedAt
          ).toFixed(0)} ms${publicMovies.length > 0 ? '' : ' (local fallback)'}.`,
        );
      };

      const publicMovies = await loadPublicMovies(supabase);
      // #region agent log
      fetch('http://127.0.0.1:7913/ingest/e5cd787e-53b7-4053-bd9e-16e1a48d76c8',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'7f6b38'},body:JSON.stringify({sessionId:'7f6b38',hypothesisId:'C',location:'App.tsx:loadPublicMovies',message:'shared library returned',data:{publicCount:publicMovies.length,revealed:gate.revealed,cache:readCachedPublicLibrary()?.length??0},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      applyPublicMovies(publicMovies);

      /**
       * 订阅公共表行变更。列表载荷不含详情字段，合并时保留已经打开过的详情。
       */
      unsubscribeRealtime = subscribeToPublicMovies(supabase, {
        onUpsert: (movie) => {
          setMovies((prev) => {
            const idx = prev.findIndex((m) => m.id === movie.id);
            if (idx >= 0) {
              const next = prev.slice();
              next[idx] = mergeMovieDetails(prev[idx], movie);
              return next;
            }
            return [movie, ...prev];
          });
        },
        onDelete: (movieId) => {
          setMovies((prev) => prev.filter((m) => m.id !== movieId));
        },
        onError: (err) => {
          console.warn('Realtime update failed:', err);
        },
      });

      void (async () => {
        try {
          const uid = await ensureAnonymousSession(supabase);
          supabaseUidRef.current = uid;
          try {
            await migrateLocalStorageOnce(supabase, uid);
          } catch (err) {
            console.warn('localStorage → saved migration failed:', err);
          }
          try {
            const migration = await migrateSavedMoviesToPublic(supabase, uid);
            if (migration.migrated > 0 || migration.merged > 0) {
              applyPublicMovies(await loadPublicMovies(supabase));
            }
          } catch (err) {
            console.warn('saved → public migration failed:', err);
          }
        } catch (err) {
          console.error('Anonymous auth failed after library image reads started:', err);
        }
      })();
    })().catch((err) => {
      console.error('Failed to initialize Supabase:', err);
      gate.pendingFailed = true;
      // #region agent log
      fetch('http://127.0.0.1:7913/ingest/e5cd787e-53b7-4053-bd9e-16e1a48d76c8',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'7f6b38'},body:JSON.stringify({sessionId:'7f6b38',hypothesisId:'A',location:'App.tsx:libraryInitCatch',message:'shared library init failed',data:{error:err instanceof Error?err.message:String(err),revealed:gate.revealed},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
      if (gate.revealed) {
        const frame = nextHydrationFrame({
          elapsedMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
          budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
          liveMovies: null,
          loadFailed: true,
          cachedMovies: readCachedPublicLibrary(),
          seedMovies: seedLibraryMovies(),
        });
        if (frame.movies) setMovies(frame.movies);
        setLibraryActionError('Could not connect to shared library.');
      }
      console.info(
        `[Library] Initialization stopped after ${(
          performance.now() - libraryLoadStartedAt
        ).toFixed(0)} ms.`,
      );
    });
    }

    return () => {
      if (revealTimeoutId != null) window.clearTimeout(revealTimeoutId);
    };
  }, []);

  /**
   * Strict Mode / HMR：主 effect cleanup 会清掉 reveal 定时器；片库未就绪时在此补调度。
   */
  useEffect(() => {
    if (isMoviesHydrated) return;
    if (holdStartupReveal || isLoadingWallDebugPaused) return;
    const id = window.setTimeout(() => {
      resumeLibraryStartupRevealRef.current?.();
    }, 0);
    return () => window.clearTimeout(id);
  }, [isMoviesHydrated, holdStartupReveal, isLoadingWallDebugPaused]);

  useEffect(() => {
    holdStartupRevealRef.current = holdStartupReveal;
  }, [holdStartupReveal]);

  /** 调试面板暂停 / 永久持有：同步暂停 3 秒 hydration 计时。 */
  useEffect(() => {
    if (isMoviesHydrated) return;
    if (holdStartupReveal || isLoadingWallDebugPaused) {
      pauseLibraryStartupRevealRef.current?.();
      return;
    }
    resumeLibraryStartupRevealRef.current?.();
  }, [holdStartupReveal, isLoadingWallDebugPaused, isMoviesHydrated]);

  /** 片库加载期间播放加载音；hydration 完成或 effect cleanup 时立即暂停并归零。 */
  useEffect(() => {
    if (isMoviesHydrated) {
      stopLibraryLoadingSound();
      return;
    }
    if (holdStartupReveal || isLoadingWallDebugPaused) {
      stopLibraryLoadingSound();
      return;
    }

    startLibraryLoadingSound();
    return stopLibraryLoadingSound;
  }, [
    isMoviesHydrated,
    holdStartupReveal,
    isLoadingWallDebugPaused,
    startLibraryLoadingSound,
    stopLibraryLoadingSound,
  ]);

  useEffect(() => {
    if (!selectedMovie && trailerIframeRef.current) {
      trailerIframeRef.current.src = '';
    }
    if (!selectedMovie) {
      if (!isScopedPosterUploadOpen) {
        setPendingPosterUrl(null);
        setPosterUploadError('');
      }
    }
  }, [selectedMovie, isScopedPosterUploadOpen]);

  /** 合并/刷新列表后，保持详情 modal 中的影片与 `movies` 同源；条目已删除时关闭 modal。 */
  useEffect(() => {
    setSelectedMovie((prev) => {
      if (!prev) return null;
      const fresh = movies.find((m) => m.id === prev.id);
      return fresh ?? null;
    });
  }, [movies]);

  /** 海报上传进行中时，底部「Applying…」点动画。 */
  useEffect(() => {
    if (!isPosterApplying) return;
    const t = window.setInterval(() => {
      setApplyingDots((d) => (d === 3 ? 1 : ((d + 1) as 1 | 2 | 3)));
    }, 400);
    return () => window.clearInterval(t);
  }, [isPosterApplying]);

  const getYouTubeEmbedUrl = (url: string) => {
    if (!url) return '';
    
    // Extract video ID from various formats
    let videoId = '';
    
    const watchMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([^&?/\s]+)/);
    if (watchMatch && watchMatch[1]) {
      videoId = watchMatch[1];
    }

    if (videoId) {
      return `https://www.youtube.com/embed/${videoId}`;
    }

    return url;
  };

  const getTrailerEmbedSrc = (url: string) => {
    const embedUrl = getYouTubeEmbedUrl(url);
    if (!embedUrl) return '';

    const params = new URLSearchParams({
      autoplay: '1',
      mute: '0',
      controls: '1',
      rel: '0',
      playsinline: '1',
      origin: window.location.origin,
    });

    return `${embedUrl}?${params.toString()}`;
  };

  /** 关闭预览内海报上传面板（不关闭海报预览）。 */
  const closeScopedPosterUpload = useCallback(() => {
    setIsScopedPosterUploadOpen(false);
    setPendingPosterUrl(null);
    setPosterUploadError('');
  }, []);

  /** 退出 Film DNA 模式并中止进行中的 Edge 请求。 */
  const exitFilmDnaMode = useCallback(() => {
    if (filmDnaExitTimeoutRef.current) {
      clearTimeout(filmDnaExitTimeoutRef.current);
      filmDnaExitTimeoutRef.current = null;
    }
    setIsFilmDnaExiting(false);
    filmDnaAbortRef.current?.abort();
    filmDnaAbortRef.current = null;
    pendingJumpMovieRef.current = null;
    setIsFilmDnaJumpAnimating(false);
    setFilmDnaLoadingReason('open');
    setIsFilmDnaOpen(false);
    setFilmDnaTree(null);
    setFilmDnaError('');
    setFilmDnaStatus('idle');
  }, []);

  /** 开始退出 Film DNA 动画，400ms 后完全关闭。切换图标点击时使用（ESC 直接调用 exitFilmDnaMode）。 */
  const beginExitFilmDna = useCallback(() => {
    if (!isFilmDnaOpen || isFilmDnaExiting) return;
    filmDnaAbortRef.current?.abort();
    filmDnaAbortRef.current = null;

    // Attempt frame-local FLIP exit: capture center node and frame rects before any state changes.
    let heroSet = false;
    {
      const centerEl = dnaCenterNodeRef.current;
      const frameEl = posterPreviewFrameRef.current;
      const layout = posterPreviewLayoutRef.current;
      if (centerEl && frameEl && layout && layout.dispW > 0 && layout.dispH > 0) {
        const centerPosterImg = centerEl.querySelector('img');
        const sV = centerPosterImg?.getBoundingClientRect();
        const fV = frameEl.getBoundingClientRect();
        if (sV && sV.width > 0 && sV.height > 0 && fV.width > 0 && fV.height > 0) {
          setDnaExitHeroGeometry({
            sourceLocalRect: {
              left: sV.left - fV.left,
              top: sV.top - fV.top,
              width: sV.width,
              height: sV.height,
            },
            targetLocalRect: {
              left: (layout.maxW - layout.dispW) / 2,
              top: (layout.maxH - layout.dispH) / 2,
              width: layout.dispW,
              height: layout.dispH,
            },
          });
          heroSet = true;
        }
      }
    }

    // Fallback: recompute scale-based morph when FLIP geometry is unavailable.
    if (!heroSet) {
      const host = mainPreviewHostRef.current;
      const layout = posterPreviewLayoutRef.current;
      if (host && layout && layout.dispH > 0) {
        const { width: hostW, height: hostH } = host.getBoundingClientRect();
        if (hostW > 0 && hostH > 0) {
          const stageScale = Math.min(hostW / 1080, hostH / 871);
          if (stageScale > 0) {
            setFilmDnaEnterScale(Math.max(2, Math.min(12, layout.dispH / (171 * stageScale))));
          }
        }
      }
    }

    setIsFilmDnaExiting(true);
    filmDnaExitTimeoutRef.current = setTimeout(() => {
      filmDnaExitTimeoutRef.current = null;
      setIsFilmDnaExiting(false);
      setIsFilmDnaOpen(false);
      setDnaExitHeroGeometry(null);
      setDnaExitHeroRun(false);
      setFilmDnaTree(null);
      setFilmDnaError('');
      setFilmDnaStatus('idle');
      setFilmDnaLoadingReason('open');
    }, 400);
    pendingJumpMovieRef.current = null;
    setIsFilmDnaJumpAnimating(false);
  }, [isFilmDnaOpen, isFilmDnaExiting]);

  const onPlayCenterTrailer = useCallback(() => {
    if (!posterPreviewMovie) return;
    setSelectedMovie(posterPreviewMovie);
    setModalMode('trailer');
  }, [posterPreviewMovie]);

  /**
   * 载入或生成给定中心影片的 Film DNA 图（缓存优先，海报回填，失败置 error）。
   * 调用方负责在调用前设置 `filmDnaStatus = 'loading'` 与中止控制器。
   * 首次进入与「Jump Here」跳转共用此逻辑，确保加载完成后图谱以相同 fade-in 出现。
   *
   * @param movie 作为新中心的影片
   * @param ac 中止控制器（切换/退出时取消）
   */
  const runFilmDnaGraphLoad = useCallback(
    async (movie: Movie, ac: AbortController) => {
      const supabase = supabaseRef.current ?? getSupabaseClient();
      supabaseRef.current = supabase;
      const libraryMovies = () =>
        moviesRef.current.map((m) => ({
          id: m.id,
          title: m.title,
          year: m.year,
          posterUrl: m.posterUrl,
          posterStoragePath: m.posterStoragePath,
        }));
      try {
        // Check for a persisted graph before calling OpenAI.
        const cached = await loadFilmDnaGraph(supabase, movie.id);
        if (ac.signal.aborted) return;
        if (cached) {
          const hydratedCached = await hydrateFilmDnaTreePosters(supabase, cached, {
            libraryMovies: libraryMovies(),
            signal: ac.signal,
          });
          if (ac.signal.aborted) return;
          setFilmDnaTree(hydratedCached);
          setFilmDnaStatus('ready');
          return;
        }

        const tree = await invokeGenerateFilmDna(
          supabase,
          {
            title: movie.title,
            year: movie.year,
            director: movie.director,
            writer: movie.writer,
            genres: movie.genre,
            plot: movie.plot,
            tagline: movie.tagline,
          },
          {
            libraryMovies: libraryMovies(),
            signal: ac.signal,
          },
        );
        if (ac.signal.aborted) return;
        setFilmDnaTree(tree);
        setFilmDnaStatus('ready');
        // Persist the hydrated graph — non-blocking, failure must not affect render.
        void saveFilmDnaGraph(supabase, movie.id, movie.title, movie.year, tree);
      } catch (err) {
        if (ac.signal.aborted) return;
        setFilmDnaStatus('error');
        setFilmDnaError(
          err instanceof Error ? err.message : 'Could not generate Film DNA.',
        );
      }
    },
    [],
  );

  const prefetchFilmDnaForMovie = useCallback((movie: Movie) => {
    const movieId = movie.id?.trim();
    if (!movieId) return;
    if (bgDnaInFlightRef.current.has(movieId)) return;
    bgDnaInFlightRef.current.add(movieId);
    void (async () => {
      const supabase = supabaseRef.current ?? getSupabaseClient();
      supabaseRef.current = supabase;
      try {
        const cached = await loadFilmDnaGraph(supabase, movieId);
        if (cached) return;
        const libraryMovies = [movie, ...moviesRef.current.filter((m) => m.id !== movie.id)].map(
          (m) => ({
            id: m.id,
            title: m.title,
            year: m.year,
            posterUrl: m.posterUrl,
            posterStoragePath: m.posterStoragePath,
          }),
        );
        const tree = await invokeGenerateFilmDna(
          supabase,
          {
            title: movie.title,
            year: movie.year,
            director: movie.director,
            writer: movie.writer,
            genres: movie.genre,
            plot: movie.plot,
            tagline: movie.tagline,
          },
          { libraryMovies },
        );
        await saveFilmDnaGraph(supabase, movieId, movie.title, movie.year, tree);
      } catch (err) {
        console.warn('[Film DNA prefetch] failed for', movie.title, err);
      } finally {
        bgDnaInFlightRef.current.delete(movieId);
      }
    })();
  }, []);

  /**
   * 解析 Film DNA 节点对应的库内影片（标题归一化 + 年份匹配）。
   * 返回完整 `Movie`（含稳定 `id`），供 trailer / Jump Here 以稳定 id 操作，避免仅靠标题。
   *
   * @param node Film DNA 子节点
   */
  const resolveLibraryMovieForNode = useCallback(
    (node: FilmDnaNode): Movie | null => {
      const nodeKey = normalizeFilmTitleKey(node.title);
      return (
        moviesRef.current.find(
          (m) =>
            normalizeFilmTitleKey(m.title) === nodeKey &&
            (node.year == null || m.year === node.year),
        ) ?? null
      );
    },
    [],
  );

  const onPlayNodeTrailer = useCallback(
    (node: FilmDnaNode) => {
      const match = resolveLibraryMovieForNode(node);
      if (match) {
        setSelectedMovie(match);
        setModalMode('trailer');
      } else {
        console.warn('[FilmDNA] No library match for node:', node.title, node.year);
      }
    },
    [resolveLibraryMovieForNode],
  );

  const isFilmDnaNodeInLibrary = useCallback(
    (node: FilmDnaNode): boolean => resolveLibraryMovieForNode(node) != null,
    [resolveLibraryMovieForNode],
  );

  /**
   * 「Jump Here」点击：解析目标库影片并启动移动到中心的过渡。
   * 移动结束前不进入 loading（见 {@link onFilmDnaJumpMoveComplete}）。
   * 动画或加载进行中时忽略重复点击。
   *
   * @param node 被点击的库内子节点
   */
  const onJumpToFilmDnaNode = useCallback(
    (node: FilmDnaNode) => {
      if (isFilmDnaJumpAnimating || filmDnaStatus === 'loading') return;
      const target = resolveLibraryMovieForNode(node);
      if (!target) {
        console.warn('[FilmDNA] Jump: no library match for node:', node.title, node.year);
        return;
      }
      if (posterPreviewMovie && target.id === posterPreviewMovie.id) return;
      pendingJumpMovieRef.current = target;
      setIsFilmDnaJumpAnimating(true);
    },
    [isFilmDnaJumpAnimating, filmDnaStatus, resolveLibraryMovieForNode, posterPreviewMovie],
  );

  /**
   * 移动到中心动画完成后：将中心切换为跳转目标并进入 jump 加载流程。
   * 更新 `posterPreviewMovie` 使退出预览 / Info / 上传 / 预告片均对齐新中心。
   */
  const onFilmDnaJumpMoveComplete = useCallback(() => {
    const target = pendingJumpMovieRef.current;
    if (!target) {
      setIsFilmDnaJumpAnimating(false);
      return;
    }
    pendingJumpMovieRef.current = null;
    setPosterPreviewMovie(target);
    // 新中心若已在当前筛选结果中（卡片已挂载/注册），把模糊 Library 滚动到该卡片，
    // 使日后 back 收缩 FLIP 有真实目标。不在结果集中则不动（不改筛选），back 走即时关闭。
    if (movieLibraryItemElsRef.current.has(target.id)) {
      setPendingScrollMovieId(target.id);
    }
    filmDnaAbortRef.current?.abort();
    const ac = new AbortController();
    filmDnaAbortRef.current = ac;
    setFilmDnaLoadingReason('jump');
    setFilmDnaStatus('loading');
    setFilmDnaTree(null);
    setFilmDnaError('');
    setIsFilmDnaJumpAnimating(false);
    void runFilmDnaGraphLoad(target, ac);
  }, [runFilmDnaGraphLoad]);

  const onAddMovieFromDnaNode = useCallback((node: FilmDnaNode) => {
    if (!node.title?.trim()) {
      console.warn('[FilmDNA] Cannot add movie: node has no title', node);
      return;
    }
    setNewMovieTitle(node.title.trim());
    setIsAddModalOpen(true);
  }, []);

  /**
   * 进入 Film DNA 模式并调用 `generate-film-dna`（与 Info 互斥，由调用方先 `setIsInfoMode(false)`）。
   *
   * @param movie 当前海报预览影片
   */
  const enterFilmDnaMode = useCallback(
    (movie: Movie) => {
      // Compute morph scale: how much larger the preview poster is vs the DNA center node.
      {
        const host = mainPreviewHostRef.current;
        const layout = posterPreviewLayoutRef.current;
        if (host && layout && layout.dispH > 0) {
          const { width: hostW, height: hostH } = host.getBoundingClientRect();
          if (hostW > 0 && hostH > 0) {
            const stageScale = Math.min(hostW / 1080, hostH / 871);
            if (stageScale > 0) {
              setFilmDnaEnterScale(Math.max(2, Math.min(12, layout.dispH / (171 * stageScale))));
            }
          }
        }
      }
      filmDnaAbortRef.current?.abort();
      const ac = new AbortController();
      filmDnaAbortRef.current = ac;
      pendingJumpMovieRef.current = null;
      setIsFilmDnaJumpAnimating(false);
      setFilmDnaLoadingReason('open');
      setIsFilmDnaOpen(true);
      setIsFilmDnaExiting(false);
      setFilmDnaStatus('loading');
      setFilmDnaTree(null);
      setFilmDnaError('');
      void runFilmDnaGraphLoad(movie, ac);
    },
    [runFilmDnaGraphLoad],
  );

  /**
   * 切换 Film DNA 模式：再次点击图标或 ESC 退出；进入时关闭 Info 并拉取 DNA。
   *
   * @param movie 当前海报预览影片
   */
  const toggleFilmDnaMode = useCallback(
    (movie: Movie) => {
      if (isFilmDnaOpen) {
        beginExitFilmDna();
        return;
      }
      setIsInfoMode(false);
      enterFilmDnaMode(movie);
    },
    [isFilmDnaOpen, beginExitFilmDna, enterFilmDnaMode],
  );

  /** 关闭全屏海报预览并重置缩放/平移。 */
  const closePosterPreview = useCallback(() => {
    exitFilmDnaMode();
    setIsScopedPosterUploadOpen(false);
    setPendingPosterUrl(null);
    setPosterUploadError('');
    setIsPosterPreviewOpen(false);
    setPosterPreviewMovie(null);
    setPreviewSearchQuery('');
    setPreviewSearchDropdownOpen(false);
    setPreviewSearchHighlight(0);
    setIsPreviewTrailerPlaying(false);
    setIsVhs3dOpen(false);
    setIsInfoMode(false);
    setPreviewNaturalSize(null);
    setPreviewSliderPercent(100);
    setPreviewPan({ x: 0, y: 0 });
    setIsPreviewDragging(false);
    setIsPosterPreviewEnterAnimating(false);
    setPosterPreviewEnterRun(false);
    setPreviewSourceHeroRequest(null);
    setPreviewSourceHeroGeometry(null);
    setActivePreviewSourceKey(null);
    setPreviewExitHeroGeometry(null);
    setPreviewExitHeroRun(false);
    previewExitFinishOnceRef.current = false;
    posterPreviewEnterFinishOnceRef.current = false;
    previewDragRef.current = {
      pointerId: null,
      startX: 0,
      startY: 0,
      startPanX: 0,
      startPanY: 0,
      moved: false,
    };
  }, [exitFilmDnaMode]);

  /** 收缩 FLIP 结束（transitionend 或兜底超时）：执行真正的关闭。仅触发一次。 */
  const finishPreviewExitShrink = useCallback(() => {
    if (previewExitFinishOnceRef.current) return;
    previewExitFinishOnceRef.current = true;
    closePosterPreview();
  }, [closePosterPreview]);

  /**
   * Preview back 图标：把当前预览海报收缩回库内对应卡片，再关闭。
   * 仅当真实的库内目标元素存在且可量测时播放；否则（被筛除/未挂载/缩放动画中/
   * reduce-motion/子模式）回退到即时 {@link closePosterPreview}。不改动任何筛选/搜索状态。
   * backdrop / shell 关闭仍走 closePosterPreview，保持瞬时无收缩。
   */
  const closePreviewWithShrink = useCallback(() => {
    const fallback = () => closePosterPreview();
    // 子模式（Info / Film DNA）、上传待确认、入场动画中、或无影片：直接关闭。
    if (
      isPosterPreviewEnterAnimating ||
      isInfoMode ||
      isFilmDnaOpen ||
      (isScopedPosterUploadOpen && Boolean(pendingPosterUrl) && !isPosterApplying) ||
      !posterPreviewMovie
    ) {
      return fallback();
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return fallback();
    }
    const frameEl = posterPreviewFrameRef.current;
    const layout = posterPreviewLayoutRef.current;
    if (!frameEl || !layout || layout.dispW < 1 || layout.dispH < 1) return fallback();

    // 目标：库内该影片卡片中的海报 img（与入场取源同一选择器）；缺失即回退。
    const root = movieLibraryItemElsRef.current.get(posterPreviewMovie.id);
    if (!root) return fallback();
    const targetEl =
      (root.querySelector('img[alt]:not([alt=""])') as HTMLElement | null) ?? root;

    const frame = frameEl.getBoundingClientRect();
    if (frame.width < 1 || frame.height < 1) return fallback();
    const tRect = targetEl.getBoundingClientRect();
    if (tRect.width < 1 || tRect.height < 1) return fallback();

    // source：优先量测当前 img 实屏矩形（兼顾缩放/平移）；缺失时退回居中 Fit 矩形。
    const imgRect = previewPosterImgRef.current?.getBoundingClientRect();
    const sourceLocalRect =
      imgRect && imgRect.width >= 1 && imgRect.height >= 1
        ? {
            left: imgRect.left - frame.left,
            top: imgRect.top - frame.top,
            width: imgRect.width,
            height: imgRect.height,
          }
        : {
            left: (frame.width - layout.dispW) / 2,
            top: (frame.height - layout.dispH) / 2,
            width: layout.dispW,
            height: layout.dispH,
          };
    const targetLocalRect = {
      left: tRect.left - frame.left,
      top: tRect.top - frame.top,
      width: tRect.width,
      height: tRect.height,
    };

    previewExitFinishOnceRef.current = false;
    setPreviewExitHeroRun(false);
    setPreviewExitHeroGeometry({ sourceLocalRect, targetLocalRect });
  }, [
    isPosterPreviewEnterAnimating,
    isInfoMode,
    isFilmDnaOpen,
    isScopedPosterUploadOpen,
    pendingPosterUrl,
    isPosterApplying,
    posterPreviewMovie,
    closePosterPreview,
  ]);

  /** 收缩 FLIP：geometry 就绪后双 rAF 启动 CSS transition（镜像 enter / DNA exit）。 */
  useLayoutEffect(() => {
    if (!previewExitHeroGeometry || previewExitHeroRun) return;
    let cancelled = false;
    let innerId = 0;
    const outerId = window.requestAnimationFrame(() => {
      innerId = window.requestAnimationFrame(() => {
        if (!cancelled) setPreviewExitHeroRun(true);
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outerId);
      if (innerId) window.cancelAnimationFrame(innerId);
    };
  }, [previewExitHeroGeometry, previewExitHeroRun]);

  /** 收缩 FLIP `transitionend` 未触发时兜底关闭。 */
  useEffect(() => {
    if (!previewExitHeroRun) return;
    const tid = window.setTimeout(
      finishPreviewExitShrink,
      POSTER_PREVIEW_ENTER_TRANSITION_MS + 120,
    );
    return () => window.clearTimeout(tid);
  }, [previewExitHeroRun, finishPreviewExitShrink]);

  /**
   * Scheme A：在 shell（侧栏 / 顶栏 / 窗口控件）捕获阶段先关闭主区内浮层（海报预览 / 预告片），不 `stopPropagation`，
   * 以便同一指针序列中原控件照常触发。
   */
  const onShellPointerDownCloseScopedOverlays = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      if (isPosterPreviewOpen) {
        if (isPosterPreviewEnterAnimating) return;
        if (isInfoMode || isFilmDnaOpen) return;
        const awaiting =
          isScopedPosterUploadOpen && Boolean(pendingPosterUrl) && !isPosterApplying;
        if (awaiting) return;
        closePosterPreview();
        return;
      }
      if (selectedMovie && modalMode === 'trailer') {
        setSelectedMovie(null);
      }
    },
    [
      isPosterPreviewOpen,
      isPosterPreviewEnterAnimating,
      isInfoMode,
      isFilmDnaOpen,
      isScopedPosterUploadOpen,
      pendingPosterUrl,
      isPosterApplying,
      selectedMovie,
      modalMode,
      closePosterPreview,
    ],
  );

  /** 预览打开时 ESC：先关 Film DNA → 再退出 Info Mode → 否则关闭预览（选图待 Apply/Cancel 时不响应）。 */
  useEffect(() => {
    if (!isPosterPreviewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isPosterPreviewEnterAnimating) return;
      if (previewSearchDropdownOpen) {
        e.preventDefault();
        setPreviewSearchDropdownOpen(false);
        return;
      }
      if (isVhs3dOpen && isPreviewTrailerPlaying) {
        e.preventDefault();
        setIsPreviewTrailerPlaying(false);
        if (!isEditTrailerModalOpen) setSelectedMovie(null);
        return;
      }
      if (isVhs3dOpen) {
        e.preventDefault();
        setIsVhs3dOpen(false);
        return;
      }
      if (isFilmDnaOpen) {
        e.preventDefault();
        exitFilmDnaMode();
        return;
      }
      if (isInfoMode) {
        e.preventDefault();
        setIsInfoMode(false);
        return;
      }
      if (
        isScopedPosterUploadOpen &&
        Boolean(pendingPosterUrl) &&
        !isPosterApplying
      ) {
        return;
      }
      e.preventDefault();
      closePosterPreview();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isPosterPreviewOpen,
    isPosterPreviewEnterAnimating,
    isFilmDnaOpen,
    isInfoMode,
    isScopedPosterUploadOpen,
    pendingPosterUrl,
    isPosterApplying,
    previewSearchDropdownOpen,
    isVhs3dOpen,
    isPreviewTrailerPlaying,
    isEditTrailerModalOpen,
    exitFilmDnaMode,
    closePosterPreview,
  ]);

  /** 预览打开时测量大图是否在视口内，并记下片库条数与侧栏 dim。 */
  useEffect(() => {
    if (!isPosterPreviewOpen || !posterPreviewMovie) return;
    const measure = (phase: string) => {
      const img = previewPosterImgRef.current;
      const frame = posterPreviewFrameRef.current;
      const ir = img?.getBoundingClientRect();
      const fr = frame?.getBoundingClientRect();
      const src = img?.currentSrc || img?.getAttribute('src') || '';
      const genreIcon = document.querySelector('aside img[width="20"]');
      const calendar = document.querySelector('aside img[src*="CalendarDot"]');
      const star = document.querySelector('aside button[aria-label="1 star"]');
      const all = [...document.querySelectorAll('aside button')].find((node) =>
        node.textContent?.includes('All Films'),
      );
      const recent = [...document.querySelectorAll('aside button')].find((node) =>
        node.textContent?.includes('Recently Added'),
      );
      const allImg = all?.querySelector('img');
      const recentImg = recent?.querySelector('img');
      // #region agent log
      fetch('http://127.0.0.1:7913/ingest/e5cd787e-53b7-4053-bd9e-16e1a48d76c8',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'7f6b38'},body:JSON.stringify({sessionId:'7f6b38',runId:phase,hypothesisId:'D',location:'App.tsx:previewMeasure',message:'preview poster and sidebar metrics',data:{phase,title:posterPreviewMovie.title,movieCount:movies.length,cast:posterPreviewMovie.cast?.length??0,srcEmpty:!src,srcHost:src?(()=>{try{return new URL(src).host}catch{return 'relative'}})():'',natural:img?.naturalWidth??0,imgOp:img?getComputedStyle(img).opacity:null,imgW:ir?Math.round(ir.width):0,imgH:ir?Math.round(ir.height):0,imgX:ir?Math.round(ir.x):null,frameW:fr?Math.round(fr.width):0,frameH:fr?Math.round(fr.height):0,frameX:fr?Math.round(fr.x):null,frameTransform:frame?getComputedStyle(frame).transform:null,vw:window.innerWidth,genreW:genreIcon?Math.round(genreIcon.getBoundingClientRect().width):null,calendarW:calendar?Math.round(calendar.getBoundingClientRect().width):null,starCx:star?Math.round(star.getBoundingClientRect().x+star.getBoundingClientRect().width/2):null,genreCx:genreIcon?Math.round(genreIcon.getBoundingClientRect().x+genreIcon.getBoundingClientRect().width/2):null,calendarCx:calendar?Math.round(calendar.getBoundingClientRect().x+calendar.getBoundingClientRect().width/2):null,allOpacity:all?getComputedStyle(all).opacity:null,allColor:all?getComputedStyle(all).color:null,allImgOp:allImg?getComputedStyle(allImg).opacity:null,recentOpacity:recent?getComputedStyle(recent).opacity:null,recentColor:recent?getComputedStyle(recent).color:null,recentImgOp:recentImg?getComputedStyle(recentImg).opacity:null},timestamp:Date.now()})}).catch(()=>{});
      // #endregion
    };
    measure('open');
    const later = window.setTimeout(() => measure('settled'), 450);
    return () => window.clearTimeout(later);
  }, [isPosterPreviewOpen, isPreviewTrailerPlaying, movies.length, posterPreviewMovie]);

  /** 预览打开时将焦点移入 overlay；并屏蔽 Enter/Space 的默认「激活按钮」行为（预览仅响应 ESC 与 Z）。 */
  useEffect(() => {
    if (!isPosterPreviewOpen) return;
    posterPreviewOverlayRef.current?.focus?.();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const ae = document.activeElement;
      if (
        ae instanceof HTMLInputElement ||
        ae instanceof HTMLTextAreaElement ||
        ae instanceof HTMLSelectElement ||
        (ae instanceof HTMLElement && ae.isContentEditable)
      ) {
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true } as any);
  }, [isPosterPreviewOpen]);

  /**
   * 海报预览打开时：`Z` 仅在 Fit 与 Fit Width 间切换（不到 100%）；预览区内任意位置生效。
   */
  useEffect(() => {
    if (!isPosterPreviewOpen) {
      previewPointerOverImgRef.current = false;
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key !== 'z' && e.key !== 'Z') return;
      if (isPosterPreviewEnterAnimating) return;
      if (isInfoMode || isFilmDnaOpen || isVhs3dOpen) return;
      const ae = document.activeElement;
      if (
        ae instanceof HTMLInputElement ||
        ae instanceof HTMLTextAreaElement ||
        ae instanceof HTMLSelectElement ||
        (ae instanceof HTMLElement && ae.isContentEditable)
      ) {
        return;
      }
      const { fitPct, fitWidthPct } = previewSliderRangeRef.current;
      if (isNearPreviewZoomPercent(fitPct, fitWidthPct)) {
        const now = Date.now();
        if (now - uiDisabledAudioLastPlayAtRef.current > 180) {
          uiDisabledAudioLastPlayAtRef.current = now;
          const audio =
            uiDisabledAudioRef.current ?? new Audio(UI_DISABLED_SOUND_SRC);
          uiDisabledAudioRef.current = audio;
          try {
            audio.currentTime = 0;
          } catch {
            // no-op
          }
          void audio.play().catch(() => {});
        }
        return;
      }
      if (previewSliderInteractionLockedRef.current) return;
      const p = previewSliderPercentRef.current;
      const nearFitWidth = isNearPreviewZoomPercent(p, fitWidthPct);
      e.preventDefault();
      setPreviewSliderPercent(nearFitWidth ? fitPct : fitWidthPct);
      setPreviewPan({ x: 0, y: 0 });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previewPointerOverImgRef.current = false;
    };
  }, [isPosterPreviewOpen, isPosterPreviewEnterAnimating, isInfoMode, isFilmDnaOpen, isVhs3dOpen]);

  /** 主区内预告片 overlay 打开时 ESC 关闭（Edit Trailer URL 弹窗占用 ESC 时跳过）。 */
  useEffect(() => {
    if (!selectedMovie || modalMode !== 'trailer') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEditTrailerModalOpen) return;
      e.preventDefault();
      setSelectedMovie(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMovie, modalMode, isEditTrailerModalOpen]);

  /** Edit Trailer URL 弹窗 ESC 关闭（不影响底部预告片浮层）。 */
  useEffect(() => {
    if (!isEditTrailerModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEditingTrailer) return;
      e.preventDefault();
      setIsEditTrailerModalOpen(false);
      setEditTrailerError('');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditTrailerModalOpen, isEditingTrailer]);

  /**
   * 从海报区域 DOM 取 `getBoundingClientRect()` 再打开预览。
   *
   * @param movie 当前影片
   * @param element 列表缩略图外壳或网格海报外壳等
   * @param enableSourceHero 是否启用可见海报矩形到 Fit 的共享动画
   */
  const openPosterPreviewFromElement = (
    movie: Movie,
    element: Element | null | undefined,
    enableSourceHero = false,
  ) => {
    const img =
      element instanceof HTMLImageElement
        ? element
        : (element?.querySelector?.('img[alt]:not([alt=""])') as HTMLImageElement | null);
    const rect = (img ?? element)?.getBoundingClientRect() ?? null;
    let naturalHint: { w: number; h: number } | null = null;
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      naturalHint = { w: img.naturalWidth, h: img.naturalHeight };
    }
    openPosterPreview(movie, rect, naturalHint, enableSourceHero);
  };

  /**
   * 打开大图预览（与上传用小 modal 分离）。
   * 传入有效 `heroFromRect` 时播放 hero 后再露出完整预览层内容。
   *
   * @param naturalHint 点击处海报 `naturalWidth/Height`；缺失时用 `heroFromRect` 宽高比推算。
   * @param enableSourceHero 使用真实海报矩形到冻结 Fit 矩形的动画
   */
  const openPosterPreview = (
    movie: Movie,
    heroFromRect?: DOMRect | null,
    naturalHint?: { w: number; h: number } | null,
    enableSourceHero = false,
  ) => {
    posterPreviewEnterFinishOnceRef.current = false;
    const hasHeroVp =
      heroFromRect != null &&
      heroFromRect.width > 1 &&
      heroFromRect.height > 1 &&
      Number.isFinite(heroFromRect.left) &&
      Number.isFinite(heroFromRect.top);
    const resolvedNatural =
      naturalHint && naturalHint.w > 0 && naturalHint.h > 0
        ? naturalHint
        : heroFromRect && heroFromRect.width > 1 && heroFromRect.height > 1
          ? {
              w: Math.max(2, Math.round(heroFromRect.width * 1000)),
              h: Math.max(2, Math.round(heroFromRect.height * 1000)),
            }
          : null;
    const hasEnterAnim = Boolean(hasHeroVp && resolvedNatural);
    let sourceHeroRequest: PreviewSourceHeroRequest | null = null;
    let initialSliderPercent: number | null = null;
    const hostRect = mainPreviewHostRef.current?.getBoundingClientRect();
    if (
      enableSourceHero &&
      hasHeroVp &&
      heroFromRect &&
      naturalHint
    ) {
      sourceHeroRequest = {
        sourceViewportRect: {
          left: heroFromRect.left,
          top: heroFromRect.top,
          width: heroFromRect.width,
          height: heroFromRect.height,
        },
        naturalSize: naturalHint,
      };
      if (hostRect && hostRect.width >= 40 && hostRect.height >= 40) {
        const frame = computePreviewPosterFrameDims(
          hostRect,
          naturalHint.w,
          naturalHint.h,
          100,
          POSTER_PREVIEW_LAYOUT_PAD_PX,
        );
        initialSliderPercent = getPreviewSliderMinPercent(frame.sFill);
      }
    }
    setPreviewSourceHeroRequest(sourceHeroRequest);
    setPreviewSourceHeroGeometry(null);
    setActivePreviewSourceKey(sourceHeroRequest ? movie.id : null);

    if (hasEnterAnim && resolvedNatural) {
      setPosterPreviewEnterRun(false);
      setIsPosterPreviewEnterAnimating(true);
      setPreviewNaturalSize(resolvedNatural);
      setPreviewPan({ x: 0, y: 0 });
      if (initialSliderPercent != null) {
        setPreviewSliderPercent(initialSliderPercent);
      } else if (hostRect && hostRect.width >= 40 && hostRect.height >= 40) {
        const pad = POSTER_PREVIEW_LAYOUT_PAD_PX;
        const maxW = Math.max(80, hostRect.width - pad * 2);
        const maxH = Math.max(80, hostRect.height - pad * 2);
        const sFill = getPreviewFillScale(resolvedNatural.w, resolvedNatural.h, maxW, maxH);
        setPreviewSliderPercent(getPreviewSliderMinPercent(sFill));
      }
    } else {
      setIsPosterPreviewEnterAnimating(false);
      setPosterPreviewEnterRun(false);
    }
    setPosterPreviewMovie(movie);
    setPreviewPosterLiveSrc('');
    exitFilmDnaMode();
    setIsInfoMode(false);
    if (!hasEnterAnim) {
      setPreviewNaturalSize(null);
      setPreviewSliderPercent(100);
      setPreviewPan({ x: 0, y: 0 });
    }
    setIsPosterPreviewOpen(true);
    const supabase = supabaseRef.current;
    if (supabase && !detailsRequestedRef.current.has(movie.id)) {
      detailsRequestedRef.current.add(movie.id);
      void loadPublicMovieDetails(supabase, movie.id)
        .then((details) => {
          if (!details) return;
          setMovies((prev) => prev.map((item) => (item.id === movie.id ? { ...item, ...details } : item)));
          setPosterPreviewMovie((prev) => (prev?.id === movie.id ? { ...prev, ...details } : prev));
          setSelectedMovie((prev) => (prev?.id === movie.id ? { ...prev, ...details } : prev));
        })
        .catch((err) => {
          detailsRequestedRef.current.delete(movie.id);
          console.warn('movie details failed:', err);
        });
    }
  };

  const finishPosterPreviewEnter = useCallback(() => {
    if (posterPreviewEnterFinishOnceRef.current) return;
    posterPreviewEnterFinishOnceRef.current = true;
    setIsPosterPreviewEnterAnimating(false);
    setPosterPreviewEnterRun(false);
    setPreviewSourceHeroRequest(null);
    setPreviewSourceHeroGeometry(null);
    setActivePreviewSourceKey(null);
  }, []);

  /**
   * Preview frame 挂载后先把 viewport source 换算为 frame-local FLIP 几何，再双 rAF 启动 transition。
   */
  useLayoutEffect(() => {
    if (!isPosterPreviewEnterAnimating || !previewNaturalSize) return;
    if (posterPreviewEnterRun) return;
    const layout = posterPreviewLayoutRef.current;
    if (!layout) return;

    if (previewSourceHeroRequest && !previewSourceHeroGeometry) {
      const frameRect = posterPreviewFrameRef.current?.getBoundingClientRect();
      if (!frameRect || frameRect.width < 1 || frameRect.height < 1) return;
      const source = previewSourceHeroRequest.sourceViewportRect;
      setPreviewSourceHeroGeometry({
        sourceLocalRect: {
          left: source.left - frameRect.left,
          top: source.top - frameRect.top,
          width: source.width,
          height: source.height,
        },
        targetLocalRect: {
          left: (frameRect.width - layout.dispW) / 2,
          top: (frameRect.height - layout.dispH) / 2,
          width: layout.dispW,
          height: layout.dispH,
        },
      });
      return;
    }

    let cancelled = false;
    let innerId = 0;
    const outerId = window.requestAnimationFrame(() => {
      innerId = window.requestAnimationFrame(() => {
        if (!cancelled) setPosterPreviewEnterRun(true);
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outerId);
      if (innerId) window.cancelAnimationFrame(innerId);
    };
  }, [
    isPosterPreviewEnterAnimating,
    previewNaturalSize,
    previewSourceHeroRequest,
    previewSourceHeroGeometry,
    previewLayoutTick,
    floatingShellSizePx.w,
    floatingShellSizePx.h,
  ]);

  /** `transitionend` 未触发时兜底结束入场动画。 */
  useEffect(() => {
    if (!posterPreviewEnterRun || !isPosterPreviewEnterAnimating) return;
    const tid = window.setTimeout(
      finishPosterPreviewEnter,
      POSTER_PREVIEW_ENTER_TRANSITION_MS + 120,
    );
    return () => window.clearTimeout(tid);
  }, [posterPreviewEnterRun, isPosterPreviewEnterAnimating, finishPosterPreviewEnter]);

  /** Film DNA 退出 FLIP：geometry 就绪后双 rAF 启动 CSS transition。 */
  useLayoutEffect(() => {
    if (!dnaExitHeroGeometry || dnaExitHeroRun) return;
    let cancelled = false;
    let innerId = 0;
    const outerId = window.requestAnimationFrame(() => {
      innerId = window.requestAnimationFrame(() => {
        if (!cancelled) setDnaExitHeroRun(true);
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(outerId);
      if (innerId) window.cancelAnimationFrame(innerId);
    };
  }, [dnaExitHeroGeometry, dnaExitHeroRun]);

  useEffect(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return;
    const bump = () => setPreviewLayoutTick((n) => n + 1);
    window.addEventListener('resize', bump);
    return () => window.removeEventListener('resize', bump);
  }, [isPosterPreviewOpen, previewNaturalSize]);

  /**
   * 侧栏开合等会改变主内容宽度，需同步重算预览布局。
   * ResizeObserver 在单帧内可能多次触发，用 rAF 合并为一次 `setPreviewLayoutTick`。
   */
  useEffect(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return;
    const host = mainPreviewHostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const scheduleBump = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setPreviewLayoutTick((n) => n + 1);
      });
    };
    const ro = new ResizeObserver(scheduleBump);
    ro.observe(host);
    return () => {
      ro.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }, [isPosterPreviewOpen, previewNaturalSize]);

  const toggleSection = (section: keyof typeof expandedSections) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  /**
   * 侧栏 Genre / Year / My Rating 是否以展开态渲染。
   * `!isMoviesHydrated` 时恒为 false（强制收起）；就绪后读取 `expandedSections`。
   */
  const isSidebarDynamicFilterExpanded = (
    section: keyof typeof expandedSections,
  ): boolean => isMoviesHydrated && expandedSections[section];

  const {
    getStaggerDelaySec,
    getListStaggerDelaySec,
    isSectionLabelReady,
    prefersReducedMotion: prefersSidebarFilterReducedMotion,
  } = useSidebarFilterStaggerReveal(isMoviesHydrated);

  const sidebarFilterHeaderOpacity = prefersSidebarFilterReducedMotion
    ? isMoviesHydrated
      ? 1
      : SIDEBAR_FILTER_LOADING_OPACITY
    : isMoviesHydrated
      ? [SIDEBAR_FILTER_REVEAL_OPACITY_FROM, 1]
      : SIDEBAR_FILTER_LOADING_OPACITY;

  const allUniqueGenres = useMemo(() => {
    const set = new Set<string>();
    movies.forEach((m) => m.genre.forEach((g) => set.add(normalizeGenreDisplayLabel(g))));
    return Array.from(set).sort();
  }, [movies]);

  const genreMovieCounts = useMemo(() => {
    const counts = new Map<string, number>();
    movies.forEach((movie) => {
      new Set<string>(movie.genre.map((genre) => normalizeGenreDisplayLabel(genre))).forEach((genre) => {
        counts.set(genre, (counts.get(genre) ?? 0) + 1);
      });
    });
    return counts;
  }, [movies]);

  const yearMovieCounts = useMemo(() => {
    const counts = new Map<string, number>();
    movies.forEach((movie) => {
      const bucket =
        movie.year >= 2020
          ? '2020s'
          : movie.year >= 2010
            ? '2010s'
            : movie.year >= 2000
              ? '2000s'
              : movie.year >= 1990
                ? '1990s'
                : 'Classic';
      counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    });
    return counts;
  }, [movies]);

  const ratingMovieCounts = useMemo(() => {
    const counts = new Map<number, number>();
    movies.forEach((movie) => {
      const rating = movie.personalRating || 0;
      counts.set(rating, (counts.get(rating) ?? 0) + 1);
    });
    return counts;
  }, [movies]);

  const recentlyAddedCount = movies.filter(isMovieRecentlyAdded).length;
  const isRecentlyAddedDisabled = recentlyAddedCount === 0;

  /** 侧栏 Genre 列表顺序（localStorage）；与 `allUniqueGenres` 合并后渲染。 */
  const [genreSidebarOrder, setGenreSidebarOrder] = useState<string[]>([]);
  const [hasCustomGenreSidebarOrder, setHasCustomGenreSidebarOrder] = useState(
    () => loadGenreSidebarOrder() !== null,
  );
  const [isGenreListExpanded, setIsGenreListExpanded] = useState(false);
  const [areGenreExtraRowsMounted, setAreGenreExtraRowsMounted] = useState(false);
  const [areGenreExtraRowsCollapsing, setAreGenreExtraRowsCollapsing] = useState(false);
  const genreExtraRowsCollapseTimeoutRef = useRef<number | null>(null);
  const sidebarScrollRef = useRef<HTMLDivElement>(null);
  const genreListRef = useRef<HTMLUListElement>(null);
  const genreDragRef = useRef<{ fromIndex: number; pointerId: number; startPointerY: number } | null>(null);
  const genreDragOverIndexRef = useRef<number | null>(null);
  const genreDragRowMidpointsRef = useRef<number[]>([]);
  const [genreDragFromIndex, setGenreDragFromIndex] = useState<number | null>(null);
  const [genreDragOverIndex, setGenreDragOverIndex] = useState<number | null>(null);
  const [genreDragPointerY, setGenreDragPointerY] = useState<number | null>(null);

  useEffect(() => {
    setGenreSidebarOrder((prev) =>
      mergeGenreSidebarOrder(prev.length > 0 ? prev : loadGenreSidebarOrder(), allUniqueGenres),
    );
  }, [allUniqueGenres]);

  const autoOrderedGenres = useMemo(() => {
    const taxonomyIndex = new Map(allUniqueGenres.map((genre, index) => [genre, index]));
    const topGenres = [...allUniqueGenres]
      .sort((a, b) => {
        const countDifference = (genreMovieCounts.get(b) ?? 0) - (genreMovieCounts.get(a) ?? 0);
        return countDifference || (taxonomyIndex.get(a) ?? 0) - (taxonomyIndex.get(b) ?? 0);
      })
      .slice(0, 7);
    const topGenreSet = new Set(topGenres);
    return [...topGenres, ...allUniqueGenres.filter((genre) => !topGenreSet.has(genre))];
  }, [allUniqueGenres, genreMovieCounts]);
  const genres = hasCustomGenreSidebarOrder ? genreSidebarOrder : autoOrderedGenres;
  const primaryGenres = genres.slice(0, 7);
  const extraGenres = genres.slice(7);
  const GENRE_ITEM_PITCH = 38;
  const GENRE_EXTRA_ROWS_TRANSITION_MS = 160;

  const finishGenreExtraRowsCollapse = useCallback(() => {
    if (genreExtraRowsCollapseTimeoutRef.current !== null) {
      window.clearTimeout(genreExtraRowsCollapseTimeoutRef.current);
      genreExtraRowsCollapseTimeoutRef.current = null;
    }
    setAreGenreExtraRowsMounted(false);
    setAreGenreExtraRowsCollapsing(false);
    sidebarScrollRef.current?.scrollTo({ top: 0 });
  }, []);

  const expandGenreExtraRows = useCallback(() => {
    setAreGenreExtraRowsMounted(true);
    setAreGenreExtraRowsCollapsing(false);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setIsGenreListExpanded(true);
      return;
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setIsGenreListExpanded(true));
    });
  }, []);

  const collapseGenreExtraRows = useCallback(() => {
    if (areGenreExtraRowsCollapsing) return;
    setAreGenreExtraRowsCollapsing(true);
    setIsGenreListExpanded(false);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.requestAnimationFrame(finishGenreExtraRowsCollapse);
      return;
    }
    genreExtraRowsCollapseTimeoutRef.current = window.setTimeout(
      finishGenreExtraRowsCollapse,
      GENRE_EXTRA_ROWS_TRANSITION_MS + 40,
    );
  }, [areGenreExtraRowsCollapsing, finishGenreExtraRowsCollapse]);

  useEffect(
    () => () => {
      if (genreExtraRowsCollapseTimeoutRef.current !== null) {
        window.clearTimeout(genreExtraRowsCollapseTimeoutRef.current);
      }
    },
    [],
  );

  /**
   * 根据指针 Y 坐标计算 Genre 列表目标插入索引（中线以上归该格，否则下一格）。
   *
   * @param clientY 视口 Y
   */
  const getGenreDropIndexFromPointer = useCallback((clientY: number): number | null => {
    const midpoints = genreDragRowMidpointsRef.current;
    if (midpoints.length === 0) return null;
    for (let i = 0; i < midpoints.length; i++) {
      if (clientY < midpoints[i]) return i;
    }
    return midpoints.length - 1;
  }, []);

  const reorderGenreSidebar = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    if (fromIndex < 0 || fromIndex >= genres.length || toIndex < 0 || toIndex >= genres.length) return;
    const next = [...genres];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    setHasCustomGenreSidebarOrder(true);
    setGenreSidebarOrder(next);
    saveGenreSidebarOrder(next);
  }, [genres]);

  const finishGenreDrag = useCallback(
    (pointerId: number) => {
      const drag = genreDragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      const from = drag.fromIndex;
      const to = genreDragOverIndexRef.current ?? from;
      genreDragRef.current = null;
      genreDragOverIndexRef.current = null;
      genreDragRowMidpointsRef.current = [];
      if (from !== to) {
        reorderGenreSidebar(from, to);
        setGenreDragFromIndex(null);
        setGenreDragOverIndex(null);
        setGenreDragPointerY(null);
        return;
      }
      setGenreDragFromIndex(null);
      setGenreDragOverIndex(null);
      setGenreDragPointerY(null);
    },
    [reorderGenreSidebar],
  );

  const onGenreHandlePointerDown = useCallback(
    (index: number) => (e: React.PointerEvent<HTMLSpanElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      const items = genreListRef.current?.querySelectorAll<HTMLElement>('[data-genre-index]');
      genreDragRowMidpointsRef.current = items
        ? Array.from(items, (item) => {
            const rect = item.getBoundingClientRect();
            return rect.top + rect.height / 2;
          })
        : [];
      genreDragRef.current = { fromIndex: index, pointerId: e.pointerId, startPointerY: e.clientY };
      genreDragOverIndexRef.current = index;
      setGenreDragFromIndex(index);
      setGenreDragOverIndex(index);
    },
    [],
  );

  const onGenreListPointerMove = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      if (!genreDragRef.current || genreDragRef.current.pointerId !== e.pointerId) return;
      setGenreDragPointerY(e.clientY);
      const to = getGenreDropIndexFromPointer(e.clientY);
      if (to !== null) {
        genreDragOverIndexRef.current = to;
        setGenreDragOverIndex(to);
      }
    },
    [getGenreDropIndexFromPointer],
  );

  const onGenreListPointerUp = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      finishGenreDrag(e.pointerId);
    },
    [finishGenreDrag],
  );

  const onGenreListPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLUListElement>) => {
      finishGenreDrag(e.pointerId);
    },
    [finishGenreDrag],
  );

  const sidebarRowCollapseTransition = prefersSidebarFilterReducedMotion
    ? { duration: 0 }
    : {
        duration: SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
        ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
      };
  const renderGenreSidebarRow = (
    genre: string,
    index: number,
    options?: { label?: string; locked?: boolean; hoverNote?: string; trailingLabel?: string },
  ) => {
    const locked = options?.locked === true;
    const isDragged = !locked && genreDragFromIndex === index;
    const reorderOffset =
      !locked && genreDragFromIndex !== null && genreDragOverIndex !== null && !isDragged
        ? genreDragFromIndex < genreDragOverIndex
          ? (index > genreDragFromIndex && index <= genreDragOverIndex ? -GENRE_ITEM_PITCH : 0)
          : genreDragFromIndex > genreDragOverIndex
            ? (index >= genreDragOverIndex && index < genreDragFromIndex ? GENRE_ITEM_PITCH : 0)
            : 0
        : 0;
    return (
      <motion.li
        key={genre}
        data-genre-index={index}
        className="w-[200px] overflow-hidden"
        initial={false}
        exit={{ opacity: 0 }}
        transition={{
          height: sidebarRowCollapseTransition,
          opacity: sidebarRowCollapseTransition,
          y: genreDragFromIndex === null ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' },
          scale: genreDragFromIndex === null ? { duration: 0 } : { duration: 0.18, ease: 'easeOut' },
        }}
        style={
          isDragged && genreDragPointerY !== null
            ? { y: genreDragPointerY - (genreDragRef.current?.startPointerY ?? 0), position: 'relative' as const, zIndex: 50, cursor: 'grabbing' as const }
            : undefined
        }
        animate={
          isDragged
            ? { scale: 1.02, height: 'auto', opacity: 1 }
            : { y: reorderOffset, scale: 1, height: 'auto', opacity: 1 }
        }
      >
        <GenreSidebarItem
          label={options?.label ?? genre}
          trailingLabel={options?.trailingLabel}
          hoverNote={options?.hoverNote}
          locked={locked}
          active={!locked && selectedGenres.includes(genre)}
          onClick={() => {
            if (locked) return;
            setIsRecentlyAddedFilter(false);
            toggleFilter(selectedGenres, genre, setSelectedGenres);
          }}
          iconSlug={genreLabelToIconSlug(genre)}
          onHandlePointerDown={locked ? () => {} : onGenreHandlePointerDown(index)}
          isDragging={!locked && genreDragFromIndex === index}
          isInert={isBackgroundInert}
        />
      </motion.li>
    );
  };

  const years = ['2020s', '2010s', '2000s', '1990s', 'Classic'];
  const ratings = [5, 4, 3, 2, 1, 0];

  const toggleFilter = <T,>(list: T[], item: T, setList: (val: T[]) => void) => {
    if (list.includes(item)) {
      setList(list.filter(i => i !== item));
    } else {
      setList([...list, item]);
    }
  };

  const handleDeleteMovie = (movie: Movie) => {
    const prevSnapshot = movies;
    setMovies((prev) => prev.filter((m) => m.id !== movie.id));

    const supabase = supabaseRef.current;
    if (!supabase) {
      setLibraryActionError('Could not delete film: not connected to shared library.');
      setMovies(prevSnapshot);
      return;
    }
    void ensureAnonymousSession(supabase)
      .then(() => deletePublicMovie(supabase, movie.id))
      .catch((err) => {
      console.error('Failed to delete public movie:', err);
      setLibraryActionError(
        err instanceof Error
          ? `Failed to delete movie: ${err.message}`
          : 'Failed to delete movie.'
      );
      setMovies(prevSnapshot);
    });
  };

  const handleRatingChange = (movieId: string, newRating: number) => {
    const current = movies.find((m) => m.id === movieId);
    if (!current) return;
    const prevSnapshot = movies;
    setMovies((prev) =>
      prev.map((m) => (m.id === movieId ? { ...m, personalRating: newRating } : m))
    );

    const supabase = supabaseRef.current;
    if (!supabase) {
      setLibraryActionError('Could not save rating: not connected to shared library.');
      setMovies(prevSnapshot);
      return;
    }
    const updatedMovie: Movie = { ...current, personalRating: newRating };
    void ensureAnonymousSession(supabase)
      .then(() => upsertPublicMovie(supabase, updatedMovie))
      .catch((err) => {
      console.error('Failed to update personal rating:', err);
      setLibraryActionError(
        err instanceof Error ? `Failed to save rating: ${err.message}` : 'Failed to save rating.'
      );
      setMovies(prevSnapshot);
    });
  };

  /**
   * 打开 Edit Trailer URL 弹窗：以当前 `selectedMovie.trailerUrl` 作为初始值，重置错误并清理上一轮 loading。
   */
  const openEditTrailerModal = () => {
    if (!selectedMovie) return;
    setEditTrailerUrlInput(selectedMovie.trailerUrl ?? '');
    setEditTrailerError('');
    setIsEditingTrailer(false);
    setIsEditTrailerModalOpen(true);
  };

  /**
   * 应用新的预告片 URL：先校验并写入 Supabase，成功后再更新 `movies` / `selectedMovie` 并关弹窗；
   * 失败则保留弹窗与背后预告预览不变。
   */
  const handleApplyEditTrailerUrl = async () => {
    if (!selectedMovie) return;
    const raw = editTrailerUrlInput.trim();
    if (!raw) {
      setEditTrailerError('Please enter a trailer URL.');
      return;
    }
    const normalized = getYouTubeEmbedUrl(raw);
    if (!normalized.includes('/embed/')) {
      setEditTrailerError('Could not parse this as a YouTube trailer URL.');
      return;
    }

    setIsEditingTrailer(true);
    setEditTrailerError('');

    const supabase = supabaseRef.current ?? getSupabaseClient();
    supabaseRef.current = supabase;

    try {
      await ensureAnonymousSession(supabase);
      await updatePublicMovieTrailerUrl(supabase, selectedMovie.id, normalized);
      const updatedMovie: Movie = { ...selectedMovie, trailerUrl: normalized };
      setMovies((prev) => prev.map((m) => (m.id === updatedMovie.id ? updatedMovie : m)));
      setSelectedMovie(updatedMovie);
      setIsEditingTrailer(false);
      setIsEditTrailerModalOpen(false);
    } catch (err) {
      console.error('Failed to persist trailer URL to public library:', err);
      setEditTrailerError(
        err instanceof Error
          ? `Could not save trailer URL: ${err.message}`
          : 'Could not save trailer URL. Please try again.',
      );
      setIsEditingTrailer(false);
    }
  };

  const resizePosterImage = (file: File) => new Promise<string>((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose an image file.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read the image file.'));
    reader.onload = () => {
      const image = new window.Image();
      image.onerror = () => reject(new Error('Failed to load the image file.'));
      image.onload = () => {
        const maxWidth = 900;
        const maxHeight = 1350;
        const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');

        if (!context) {
          reject(new Error('Failed to prepare the poster image.'));
          return;
        }

        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });

  const handlePosterFileChange = async (file: File | undefined) => {
    if (!file) return;

    setPosterUploadError('');
    try {
      const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
      if (!allowed.has(file.type)) {
        throw new Error('Unsupported image type. Please upload JPEG, PNG, or WebP.');
      }
      const maxBytes = 25 * 1024 * 1024; // 25MB
      if (file.size > maxBytes) {
        throw new Error('Image is too large. Please choose a file under 25MB.');
      }

      setPendingPosterFile(file);
      setPendingPosterUrl(URL.createObjectURL(file));
    } catch (error) {
      setPosterUploadError(error instanceof Error ? error.message : 'Failed to process poster image.');
    }
  };

  const handleUsePoster = () => {
    const targetMovie =
      isScopedPosterUploadOpen && posterPreviewMovie ? posterPreviewMovie : selectedMovie;
    if (!targetMovie) {
      setPosterUploadError('No movie selected. Please try again.');
      return;
    }
    if (!pendingPosterFile) {
      setPosterUploadError('Please choose an image first.');
      return;
    }

    const supabase = supabaseRef.current;
    if (!supabase) {
      setPosterUploadError(
        'Unable to upload poster. Please check your connection and try again.',
      );
      return;
    }

    setPosterUploadError('');

    void (async () => {
      setIsPosterApplying(true);
      try {
        await ensureAnonymousSession(supabase);
        const { posterStoragePath, signedPosterUrl } = await uploadPublicPosterFileAndSign(
          supabase,
          targetMovie.id,
          pendingPosterFile
        );

        const updatedMovie: Movie = {
          ...targetMovie,
          posterUrl: signedPosterUrl,
          posterStoragePath,
        };

        await updatePublicMoviePoster(supabase, targetMovie.id, {
          storagePath: posterStoragePath,
          posterUrl: null,
        });

        try {
          await syncLoadingWallThumbForMovie(supabase, updatedMovie, pendingPosterFile);
        } catch (thumbError) {
          console.warn('Loading wall thumbnail sync failed after poster upload:', thumbError);
        }

        setMovies((prev) =>
          prev.map((movie) => (movie.id === targetMovie.id ? updatedMovie : movie)),
        );
        setSelectedMovie((prev) => (prev?.id === targetMovie.id ? updatedMovie : prev));
        setPosterPreviewMovie((prev) => (prev?.id === targetMovie.id ? updatedMovie : prev));
        setPendingPosterUrl(null);
        setPendingPosterFile(null);
        setPosterUploadError('');
        setIsScopedPosterUploadOpen(false);
      } catch (error) {
        setPosterUploadError(error instanceof Error ? error.message : 'Failed to upload poster.');
      } finally {
        setIsPosterApplying(false);
      }
    })();
  };

  useEffect(() => {
    return () => {
      if (pendingPosterUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(pendingPosterUrl);
      }
    };
  }, [pendingPosterUrl]);

  /**
   * 从 Storage 拉取该片已存海报，刷新签名 URL，并把共享公共行的海报来源以 Storage 为准（清空外链 `poster_url`）。
   */
  const handleSyncPosterFromStorage = () => {
    if (!selectedMovie) return;

    const supabase = supabaseRef.current;
    if (!supabase) return;

    setPosterUploadError('');
    void (async () => {
      setIsPosterSyncing(true);
      try {
        await ensureAnonymousSession(supabase);
        const updatedMovie = await syncPublicMoviePosterFromStorage(supabase, selectedMovie);
        try {
          await syncLoadingWallThumbForMovie(supabase, updatedMovie);
        } catch (thumbError) {
          console.warn('Loading wall thumbnail sync failed after storage poster sync:', thumbError);
        }
        setMovies((prev) => prev.map((m) => (m.id === updatedMovie.id ? updatedMovie : m)));
        setSelectedMovie(updatedMovie);
        setPendingPosterUrl(null);
        setPosterUploadError('');
      } catch (error) {
        setPosterUploadError(
          error instanceof Error ? error.message : 'Failed to sync poster from Storage.',
        );
      } finally {
        setIsPosterSyncing(false);
      }
    })();
  };

  /**
   * Enrich + 组装完整 `Movie` 并 `upsertPublicMovie`（不含 modal / `isAdding` / 本地列表写入）。
   *
   * @param imdbId 规范小写 `tt…` id
   * @param userTrailerFromModal Add Movie modal 内用户填的预告片 URL（trim 后）
   * @returns 写入后的完整影片
   */
  const enrichAndUpsertNewMovie = async (
    imdbId: string,
    userTrailerFromModal: string,
  ): Promise<Movie> => {
    const supabase = supabaseRef.current ?? getSupabaseClient();
    supabaseRef.current = supabase;

    const { data, error } = await supabase.functions.invoke('enrich-movie-from-imdb', {
      body: { imdbId },
    });

    if (error) {
      throw new Error(error.message || 'Enrich failed');
    }

    const payload = data as {
      mediaType?: 'movie' | 'tv';
      title?: string;
      year?: number;
      runtime?: string;
      genres?: string[];
      director?: string;
      cast?: string[];
      posterUrl?: string;
      trailerUrl?: string | null;
      imdbRating?: number;
      rottenTomatoes?: number;
      contentRating?: string;
      plot?: string;
      writer?: string;
      tagline?: string;
      releaseDate?: string;
      countryOfOrigin?: string;
      alsoKnownAs?: string[];
      productionCompanies?: string[];
      boxOffice?: string;
      castDetails?: Array<{ name?: string; character?: string }>;
      error?: string;
      message?: string;
    };

    if (!payload || typeof payload === 'string' || payload.error) {
      throw new Error(
        typeof payload?.message === 'string'
          ? payload.message
          : typeof payload?.error === 'string'
            ? payload.error
            : 'Failed to enrich movie',
      );
    }

    const trailerFromEdge = payload.trailerUrl?.trim() ?? '';
    const trailerUrl = userTrailerFromModal
      ? getYouTubeEmbedUrl(userTrailerFromModal)
      : trailerFromEdge
        ? getYouTubeEmbedUrl(trailerFromEdge)
        : '';

    const posterUrl =
      payload.posterUrl && payload.posterUrl.trim()
        ? payload.posterUrl.trim()
        : 'https://picsum.photos/seed/movie/400/600';

    const castDetails: MovieCastDetail[] = Array.isArray(payload.castDetails)
      ? payload.castDetails
          .map((e) => {
            if (!e || typeof e !== 'object') return null;
            const name =
              typeof (e as { name?: string }).name === 'string'
                ? (e as { name: string }).name.trim()
                : '';
            if (!name) return null;
            const character =
              typeof (e as { character?: string }).character === 'string'
                ? (e as { character: string }).character.trim()
                : '';
            return { name, character };
          })
          .filter((x): x is MovieCastDetail => x != null)
      : [];

    const newMovie: Movie = {
      id: imdbId,
      title: payload.title ?? 'Unknown',
      year: typeof payload.year === 'number' && Number.isFinite(payload.year) ? payload.year : 0,
      genre: Array.isArray(payload.genres) ? payload.genres : [],
      director: payload.director ?? '',
      cast: Array.isArray(payload.cast)
        ? payload.cast.filter((n): n is string => typeof n === 'string')
        : [],
      imdbRating: typeof payload.imdbRating === 'number' ? payload.imdbRating : 0,
      rottenTomatoes: typeof payload.rottenTomatoes === 'number' ? payload.rottenTomatoes : 0,
      personalRating: 0,
      runtime: payload.runtime ?? '',
      posterUrl,
      trailerUrl,
      isFavorite: false,
      language: '',
      isRecentlyAdded: true,
      dateAdded: Date.now(),
      contentRating: String(payload.contentRating ?? ''),
      plot: typeof payload.plot === 'string' ? payload.plot : '',
      writer: typeof payload.writer === 'string' ? payload.writer : '',
      tagline: typeof payload.tagline === 'string' ? payload.tagline : '',
      releaseDate: typeof payload.releaseDate === 'string' ? payload.releaseDate : '',
      countryOfOrigin: typeof payload.countryOfOrigin === 'string' ? payload.countryOfOrigin : '',
      alsoKnownAs: Array.isArray(payload.alsoKnownAs)
        ? payload.alsoKnownAs.filter((s): s is string => typeof s === 'string')
        : [],
      productionCompanies: Array.isArray(payload.productionCompanies)
        ? payload.productionCompanies.filter((s): s is string => typeof s === 'string')
        : [],
      boxOffice: typeof payload.boxOffice === 'string' ? payload.boxOffice : '',
      castDetails,
      mediaType:
        payload.mediaType === 'tv' ? 'tv' : payload.mediaType === 'movie' ? 'movie' : 'movie',
    };

    let uid = supabaseUidRef.current;
    if (!uid) {
      try {
        uid = await signInAnonymously(supabase);
        supabaseUidRef.current = uid;
      } catch (authErr) {
        console.error('Anonymous auth failed before save:', authErr);
        throw new Error(
          authErr instanceof Error
            ? authErr.message
            : 'Could not sign in to save your library. Please try again.',
        );
      }
    }

    try {
      await upsertPublicMovie(supabase, newMovie);
    } catch (saveErr) {
      console.error('Failed to save new movie to public library:', saveErr);
      throw new Error(
        saveErr instanceof Error
          ? saveErr.message
          : 'Failed to save film to shared library. Please try again.',
      );
    }

    return newMovie;
  };

  /**
   * 搜索建议快加：立即插入占位、关闭 modal、滚动；后台 enrich + upsert。
   *
   * @param hit 已含非空 `imdbId` 的命中
   */
  const fastAddMovieFromSearchHit = (hit: MovieSearchHit & { imdbId: string }) => {
    const imdbId = hit.imdbId.trim().toLowerCase();
    if (!imdbId) return;
    if (moviesRef.current.some((m) => m.id.toLowerCase() === imdbId)) {
      setAddError('This film is already in FilmBase.');
      return;
    }
    const userTrailerSnapshot = newMovieTrailerUrl.trim();
    const placeholder = buildPlaceholderMovieFromSearchHit(hit);
    if (searchQuery) setSearchQuery('');
    setMovies((prev) => [placeholder, ...prev]);
    // 仅当 Library 未被海报预览 / Film DNA 叠层遮挡时滚动到新片。
    // 从 Film DNA 节点添加时叠层仍打开（isPosterPreviewOpen=true），不滚动模糊背后的 Library。
    if (!isPosterPreviewOpen) setPendingScrollMovieId(imdbId);
    setIsAddModalOpen(false);
    setNewMovieTitle('');
    setNewMovieUrl('');
    setNewMovieTrailerUrl('');
    setIsImdbEntered(false);
    setIsAddMovieImdbSectionExpanded(false);
    setAddError('');
    addMovieSearchSeqRef.current += 1;
    setAddMovieSearchHits([]);
    setAddMovieSearchLoading(false);
    setAddMovieSearchError('');
    setAddMovieSuggestionsDismissed(true);
    setAddMovieActiveSuggestionIndex(-1);

    void (async () => {
      try {
        const newMovie = await enrichAndUpsertNewMovie(imdbId, userTrailerSnapshot);
        setMovies((prev) => [newMovie, ...prev.filter((m) => m.id !== imdbId)]);
        prefetchFilmDnaForMovie(newMovie);
      } catch (err) {
        console.error('fast add enrich failed:', err);
        setMovies((prev) => prev.filter((m) => m.id !== imdbId));
        setLibraryActionError(
          err instanceof Error ? err.message : 'Failed to add film. It was removed from the list.',
        );
      }
    })();
  };

  /**
   * 使用已解析的 IMDb id 拉取元数据、写入 `filmbase_public_movies` 并更新本地列表后关闭 Add Movie modal。
   *
   * @param imdbIdRaw — 含 `tt…` 的片段或完整字符串（会规范为小写 `tt` id）。
   * @returns 是否成功完成新增并关闭 modal。
   */
  const addMovieFromImdbId = async (imdbIdRaw: string): Promise<boolean> => {
    const imdbIdMatch = imdbIdRaw.match(/tt\d+/i);
    const imdbId = imdbIdMatch ? imdbIdMatch[0].toLowerCase() : null;
    if (!imdbId) {
      setAddError("Please enter a valid IMDb URL containing 'tt...'");
      return false;
    }

    if (moviesRef.current.some((m) => m.id.toLowerCase() === imdbId)) {
      setAddError('This film is already in FilmBase.');
      return false;
    }

    setAddError('');
    setIsAdding(true);

    try {
      const newMovie = await enrichAndUpsertNewMovie(imdbId, newMovieTrailerUrl.trim());
      if (searchQuery) setSearchQuery('');
      setMovies((prev) => [newMovie, ...prev]);
      // 同上：叠层（预览 / Film DNA）打开时不滚动模糊背后的 Library。
      if (!isPosterPreviewOpen) setPendingScrollMovieId(newMovie.id);
      prefetchFilmDnaForMovie(newMovie);

      setIsAddModalOpen(false);
      setNewMovieTitle('');
      setNewMovieUrl('');
      setNewMovieTrailerUrl('');
      setIsImdbEntered(false);
      setIsAddMovieImdbSectionExpanded(false);
      return true;
    } catch (err) {
      console.error('Error invoking enrich-movie-from-imdb:', err);
      setAddError(err instanceof Error ? err.message : 'Failed to fetch film data.');
      return false;
    } finally {
      setIsAdding(false);
    }
  };

  const handleAddMovie = async () => {
    if (!newMovieUrl.trim()) return;
    await addMovieFromImdbId(newMovieUrl);
  };

  /**
   * 关闭「Add New Movie」弹窗并清空表单；添加进行中时不执行（与底部遮罩 click 行为一致）。
   */
  const closeAddMovieModal = useCallback(() => {
    if (isAdding) return;
    setIsAddModalOpen(false);
    setNewMovieTitle('');
    setNewMovieUrl('');
    setIsImdbEntered(false);
    setIsAddMovieImdbSectionExpanded(false);
    setNewMovieTrailerUrl('');
    setAddError('');
  }, [isAdding]);

  /** Add Movie 弹窗：Esc 关闭；若标题建议列表展开则第一次 Esc 仅收起建议。 */
  useEffect(() => {
    if (!isAddModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isAdding) return;
      const addMovieDropdownOpen =
        !addMovieSuggestionsDismissed &&
        newMovieTitle.trim().length >= 2 &&
        (addMovieSearchLoading || addMovieSearchHits.length > 0);
      if (addMovieDropdownOpen) {
        e.preventDefault();
        setAddMovieSuggestionsDismissed(true);
        setAddMovieActiveSuggestionIndex(-1);
        return;
      }
      e.preventDefault();
      closeAddMovieModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isAddModalOpen,
    isAdding,
    addMovieSuggestionsDismissed,
    newMovieTitle,
    addMovieSearchLoading,
    addMovieSearchHits.length,
    closeAddMovieModal,
  ]);

  /** Add Movie modal 内：标题 ≥2 字时防抖调用 `search-movies`。 */
  useEffect(() => {
    if (!isAddModalOpen) return;
    const q = newMovieTitle.trim();
    if (q.length < 2) {
      setAddMovieSearchHits([]);
      setAddMovieSearchLoading(false);
      setAddMovieSearchError('');
      setAddMovieActiveSuggestionIndex(-1);
      return;
    }

    setAddMovieSearchLoading(true);
    setAddMovieSearchError('');
    setAddMovieSearchHits([]);
    const seq = ++addMovieSearchSeqRef.current;
    const t = window.setTimeout(() => {
      void (async () => {
        const supabase = supabaseRef.current ?? getSupabaseClient();
        supabaseRef.current = supabase;
        try {
          const { data, error } = await supabase.functions.invoke('search-movies', {
            body: { query: q },
          });
          if (seq !== addMovieSearchSeqRef.current) return;
          if (error) {
            setAddMovieSearchHits([]);
            setAddMovieSearchError(error.message || 'Search failed');
            return;
          }
          const raw = data as {
            results?: MovieSearchHit[];
            error?: string;
            message?: string;
          };
          if (!raw || typeof raw === 'string' || raw.error) {
            setAddMovieSearchHits([]);
            setAddMovieSearchError(
              typeof raw?.message === 'string'
                ? raw.message
                : typeof raw?.error === 'string'
                  ? raw.error
                  : 'Search failed',
            );
            return;
          }
          const list = Array.isArray(raw.results) ? raw.results : [];
          const withImdb: Array<MovieSearchHit & { imdbId: string }> = [];
          for (const h of list) {
            if (!h || typeof h !== 'object') continue;
            const id = (h as MovieSearchHit).imdbId;
            if (typeof id !== 'string' || !id.trim()) continue;
            withImdb.push({ ...(h as MovieSearchHit), imdbId: id.trim() });
          }
          const visible = withImdb.filter(
            (h) => !isAddMovieSearchSuggestionInLibrary(h, moviesRef.current),
          );
          setAddMovieSearchHits(visible);
          setAddMovieActiveSuggestionIndex(-1);
        } catch (e) {
          if (seq !== addMovieSearchSeqRef.current) return;
          setAddMovieSearchHits([]);
          setAddMovieSearchError(e instanceof Error ? e.message : 'Search failed');
        } finally {
          if (seq === addMovieSearchSeqRef.current) {
            setAddMovieSearchLoading(false);
          }
        }
      })();
    }, 300);

    return () => {
      window.clearTimeout(t);
    };
  }, [newMovieTitle, isAddModalOpen]);

  /** Add Movie modal 关闭时作废进行中的搜索请求并清空建议 UI。 */
  useEffect(() => {
    if (isAddModalOpen) return;
    addMovieSearchSeqRef.current += 1;
    setAddMovieSearchHits([]);
    setAddMovieSearchLoading(false);
    setAddMovieSearchError('');
    setAddMovieSuggestionsDismissed(false);
    setAddMovieActiveSuggestionIndex(-1);
    setIsAddMovieImdbSectionExpanded(false);
  }, [isAddModalOpen]);

  /** Add Movie modal 打开时聚焦「Search by title」输入框。 */
  useEffect(() => {
    if (!isAddModalOpen) return;
    const id = window.requestAnimationFrame(() => {
      addMovieTitleSearchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [isAddModalOpen]);

  const resetFilters = () => {
    setSelectedGenres([]);
    setSelectedYears([]);
    setSelectedRatings([]);
    setSearchQuery('');
    setIsRecentlyAddedFilter(false);
  };

  const activeFilterCount =
    selectedGenres.length + selectedYears.length + selectedRatings.length;

  const filteredMovies = useMemo(() => {
    const filtered = movies.filter(movie => {
      // Recently Added Filter (24h)
      if (isRecentlyAddedFilter) {
        if (!isMovieRecentlyAdded(movie)) return false;
      }

      const matchesSearch = movieTitleMatchesLibrarySearch(movie.title, searchQuery);
      
      const matchesGenre =
        selectedGenres.length === 0 ||
        movie.genre.some((g) => selectedGenres.includes(normalizeGenreDisplayLabel(g)));
      
      const matchesRating = selectedRatings.length === 0 || selectedRatings.includes(movie.personalRating) || (selectedRatings.includes(0) && !movie.personalRating);

      let matchesYear = selectedYears.length === 0;
      if (!matchesYear) {
        matchesYear = selectedYears.some(bucket => {
          if (bucket === '2020s') return movie.year >= 2020;
          if (bucket === '2010s') return movie.year >= 2010 && movie.year < 2020;
          if (bucket === '2000s') return movie.year >= 2000 && movie.year < 2010;
          if (bucket === '1990s') return movie.year >= 1990 && movie.year < 2000;
          if (bucket === 'Classic') return movie.year < 1990;
          return false;
        });
      }

      return matchesSearch && matchesGenre && matchesYear && matchesRating;
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === 'title-asc') return a.title.localeCompare(b.title);
      if (sortMode === 'title-desc') return b.title.localeCompare(a.title);
      if (sortMode === 'duration-desc') {
        const durA = parseInt(a.runtime) || 0;
        const durB = parseInt(b.runtime) || 0;
        return durB - durA;
      }
      if (sortMode === 'duration-asc') {
        const durA = parseInt(a.runtime) || 0;
        const durB = parseInt(b.runtime) || 0;
        return durA - durB;
      }
      if (sortMode === 'imdb-asc') return a.imdbRating - b.imdbRating;
      if (sortMode === 'imdb-desc') return b.imdbRating - a.imdbRating;
      if (sortMode === 'rt-asc') return a.rottenTomatoes - b.rottenTomatoes;
      if (sortMode === 'rt-desc') return b.rottenTomatoes - a.rottenTomatoes;
      if (sortMode === 'personal-asc') return a.personalRating - b.personalRating;
      if (sortMode === 'personal-desc') return b.personalRating - a.personalRating;
      return 0;
    });
  }, [movies, searchQuery, selectedGenres, selectedYears, selectedRatings, sortMode, isRecentlyAddedFilter]);

  /** 新增影片后：将对应卡片/列表行滚入主片库视口顶部区域（不改变排序）。 */
  useLayoutEffect(() => {
    if (!pendingScrollMovieId || !isMoviesHydrated) return;

    const id = pendingScrollMovieId;
    const NEW_ITEM_SCROLL_TOP_BAND_PX = 100;
    let cancelled = false;
    let rafId = 0;
    let scheduledRafRetry = false;

    const tryScrollToMovie = (): boolean => {
      const el = movieLibraryItemElsRef.current.get(id);
      const container = mainLibraryScrollRef.current;
      if (!el || !container) return false;

      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const alreadyNearTop =
        eRect.top >= cRect.top - 4 &&
        eRect.top <= cRect.top + NEW_ITEM_SCROLL_TOP_BAND_PX &&
        eRect.bottom <= cRect.bottom + 12;

      if (!alreadyNearTop) {
        el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }

      return true;
    };

    if (tryScrollToMovie()) {
      setPendingScrollMovieId(null);
      return () => {
        cancelled = true;
      };
    }

    scheduledRafRetry = true;
    rafId = window.requestAnimationFrame(() => {
      if (cancelled) {
        setPendingScrollMovieId(null);
        return;
      }
      tryScrollToMovie();
      setPendingScrollMovieId(null);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (scheduledRafRetry) {
        setPendingScrollMovieId((p) => (p === id ? null : p));
      }
    };
  }, [pendingScrollMovieId, filteredMovies, viewMode, isMoviesHydrated]);

  /**
   * Poster View ↔ List View：切换前捕获锚点影片 id，切换后在目标视口滚至相近位置。
   */
  const handleLibraryViewModeChange = useCallback(
    (next: 'grid' | 'list') => {
      if (next === viewMode) return;

      const container = mainLibraryScrollRef.current;
      if (
        container &&
        container.scrollTop > VIEW_SWITCH_SCROLL_THRESHOLD_PX &&
        filteredMovies.length > 0
      ) {
        const orderedIds = filteredMovies.map((m) => m.id);
        const anchorId =
          viewMode === 'grid'
            ? findGridScrollAnchorMovieId(
                container,
                orderedIds,
                movieLibraryItemElsRef.current,
              )
            : findListScrollAnchorMovieId(
                container,
                orderedIds,
                movieLibraryItemElsRef.current,
              );
        pendingViewSwitchScrollMovieIdRef.current = anchorId;
      } else {
        pendingViewSwitchScrollMovieIdRef.current = null;
      }

      setViewMode(next);
    },
    [viewMode, filteredMovies],
  );

  /** 视图切换后：按锚点影片 id 恢复目标视图的纵向滚动。 */
  useLayoutEffect(() => {
    const anchorId = pendingViewSwitchScrollMovieIdRef.current;
    if (!anchorId || !isMoviesHydrated) return;

    pendingViewSwitchScrollMovieIdRef.current = null;

    let cancelled = false;
    let rafId = 0;

    const tryScrollToAnchor = (): boolean => {
      const el = movieLibraryItemElsRef.current.get(anchorId);
      const container = mainLibraryScrollRef.current;
      if (!el || !container) return false;
      scrollLibraryItemNearTop(
        container,
        el,
        VIEW_SWITCH_SCROLL_TOP_INSET_PX,
      );
      return true;
    };

    if (tryScrollToAnchor()) {
      return () => {
        cancelled = true;
      };
    }

    rafId = window.requestAnimationFrame(() => {
      if (!cancelled) tryScrollToAnchor();
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [viewMode, isMoviesHydrated, filteredMovies]);

  /** 侧栏「All Films」是否为默认筛选态（与 `resetFilters` 后一致）。 */
  const isAllFilmsDefaultView =
    !isRecentlyAddedFilter &&
    selectedGenres.length === 0 &&
    selectedYears.length === 0 &&
    selectedRatings.length === 0 &&
    !searchQuery;

  const sidebarAllFilmsCount = useMemo(
    () =>
      resolveSidebarAllFilmsCount({
        isAllFilmsDefaultView,
        movies,
        filteredCount: filteredMovies.length,
      }),
    [isAllFilmsDefaultView, movies, filteredMovies.length],
  );

  /**
   * loading 期间 All Films 只显示第一次有数字的计数。
   * 片库在 3 秒内到达也不改这个数；hydration 后改走权威总数。
   */
  if (isMoviesHydrated) {
    loadingSidebarAllFilmsCountRef.current = null;
  } else {
    const frozenSidebarAllFilmsCount = selectLoadingSidebarAllFilmsCount(
      loadingSidebarAllFilmsCountRef.current != null,
      sidebarAllFilmsCount,
    );
    if (frozenSidebarAllFilmsCount) {
      loadingSidebarAllFilmsCountRef.current = frozenSidebarAllFilmsCount;
    }
  }
  const sidebarAllFilmsLoadingCount =
    loadingSidebarAllFilmsCountRef.current ?? sidebarAllFilmsCount;

  /** 侧栏 All Films 计数：默认态为全库，带筛选刷新时为筛选结果数。 */
  const sidebarAllFilmsSettledCount = isAllFilmsDefaultView
    ? (sidebarAllFilmsCount.display ?? 0)
    : filteredMovies.length;
  const shouldShowSidebarAllFilmsCount =
    !isRecentlyAddedFilter &&
    (!isMoviesHydrated || isAllFilmsDefaultView || activeFilterCount > 0);

  const syncPosterSizeLevelsFromGridWidth = useCallback(
    (gridWidthPx: number, options?: { preserveUserPosterSize?: boolean }) => {
      if (gridWidthPx <= 0) return;
      const nextLevels = getPosterSizeLevelsForGridWidth(gridWidthPx);
      if (nextLevels.length < 2) return;

      const widthUnchanged =
        posterSizeSyncedGridWidthRef.current != null &&
        Math.abs(gridWidthPx - posterSizeSyncedGridWidthRef.current) <=
          LIBRARY_GRID_WIDTH_EPSILON_PX;

      setPosterSizeLevels((current) =>
        posterSizeLevelArraysEqual(current, nextLevels) ? current : nextLevels,
      );

      if (widthUnchanged && posterSizeSyncedGridWidthRef.current != null) {
        return;
      }

      posterSizeSyncedGridWidthRef.current = gridWidthPx;

      if (options?.preserveUserPosterSize || posterSizeUserAdjustedRef.current) {
        setPosterSize((current) => nextLevels[nearestPosterSizeLevelIndex(nextLevels, current)]!);
        return;
      }

      setPosterSize((current) => nextLevels[nearestPosterSizeLevelIndex(nextLevels, current)]!);
    },
    [],
  );

  useLayoutEffect(() => {
    const host = mainPreviewHostRef.current;
    const probe = libraryGridProbeRef.current;
    if (!host || !probe) return;
    if (viewMode !== 'grid' && isMoviesHydrated) return;

    return observeLibraryGridLayoutMetrics(host, probe, (metrics) => {
      if (metrics.trackWidthPx > 0) {
        setLibraryGridContentWidthPx(metrics.trackWidthPx);
        setLibraryGridTrackMarginLeftPx(metrics.trackMarginLeftPx);
        setLoadingWallHostHeightPx(host.clientHeight);
        syncPosterSizeLevelsFromGridWidth(metrics.trackWidthPx);
      }
    });
  }, [
    viewMode,
    isMoviesHydrated,
    isSidebarOpen,
    windowMode,
    floatingShellSizePx.w,
    desktopViewportPx.w,
    syncPosterSizeLevelsFromGridWidth,
  ]);

  /**
   * 加载开始后海报墙只建一次。
   * 3 秒内片库写进 `movies`，或签名地址替换 `posterUrl`，都不再换图、不再重洗。
   */
  useEffect(() => {
    if (isMoviesHydrated) {
      loadingWallShuffleKeyRef.current = null;
      loadingWallRoundSignStartedRef.current = false;
      setLoadingWallPosters([]);
      return;
    }
    if (loadingWallShuffleKeyRef.current != null) return;
    if (loadingWallManifestFailed) {
      const posters = selectLoadingWallPosters(false, movies);
      if (!posters) return;
      loadingWallShuffleKeyRef.current = loadingWallPostersShuffleKey(movies);
      setLoadingWallPosters(posters);
      return;
    }
    if (
      !loadingWallManifestPool ||
      loadingWallManifestPool.length === 0 ||
      libraryGridContentWidthPx <= 0 ||
      loadingWallHostHeightPx <= 0 ||
      loadingWallRoundSignStartedRef.current
    ) {
      return;
    }
    const layout = computeLoadingWallLayout(libraryGridContentWidthPx, posterSize);
    const slotCount = countLoadingWallThumbSlots(
      layout.columnCount,
      layout.posterHeight,
      layout.rowGap,
      layout.columnTopOffsets,
      loadingWallHostHeightPx,
    );
    const roundItems = selectLoadingWallRoundItems(loadingWallManifestPool, slotCount);
    if (roundItems.length === 0) return;
    loadingWallRoundSignStartedRef.current = true;
    try {
      const posters = publicLoadingWallThumbPosters(roundItems);
      if (loadingWallShuffleKeyRef.current != null) return;
      loadingWallShuffleKeyRef.current = `manifest:${posters.map((poster) => poster.id).join('|')}`;
      setLoadingWallPosters(posters);
    } catch (error) {
      console.warn('Loading wall thumbnail public URL failed; falling back to posterUrl.', error);
      loadingWallRoundSignStartedRef.current = false;
      setLoadingWallManifestFailed(true);
    }
  }, [
    isMoviesHydrated,
    movies,
    loadingWallManifestPool,
    loadingWallManifestFailed,
    libraryGridContentWidthPx,
    loadingWallHostHeightPx,
    posterSize,
  ]);

  const posterPreviewLayout = useMemo(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return null;
    const host = mainPreviewHostRef.current?.getBoundingClientRect();
    if (!host || host.width < 80 || host.height < 80) return null;
    const pad = POSTER_PREVIEW_LAYOUT_PAD_PX;
    const nw = previewNaturalSize.w;
    const nh = previewNaturalSize.h;
    const { maxW, maxH, dispW, dispH, s, sCap, sFill, effectiveFitScale } =
      computePreviewPosterFrameDims(host, nw, nh, previewSliderPercent, pad);
    const needsPan = dispW > maxW + 0.5 || dispH > maxH + 0.5;
    return { maxW, maxH, nw, nh, sFill, effectiveFitScale, s, sCap, dispW, dispH, needsPan };
  }, [isPosterPreviewOpen, previewNaturalSize, previewSliderPercent, previewLayoutTick, floatingShellSizePx.w, floatingShellSizePx.h]);

  /** `posterPreviewLayout` 尚不可算时（首帧 host 未就绪），与 hero 后首帧同一套 maxW/maxH/disp。 */
  const previewPosterFrameFallback = useMemo(() => {
    if (posterPreviewLayout || !isPosterPreviewOpen || !previewNaturalSize) return null;
    const host = mainPreviewHostRef.current?.getBoundingClientRect();
    if (!host || host.width < 80 || host.height < 80) return null;
    return computePreviewPosterFrameDims(
      host,
      previewNaturalSize.w,
      previewNaturalSize.h,
      previewSliderPercent,
      POSTER_PREVIEW_LAYOUT_PAD_PX,
    );
  }, [posterPreviewLayout, isPosterPreviewOpen, previewNaturalSize, previewSliderPercent, previewLayoutTick, floatingShellSizePx.w, floatingShellSizePx.h]);

  /** 与 range `min` 一致：有效 Fit `round(min(1,sFill)×100)`。 */
  const previewSliderMinPercent = useMemo(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return 100;
    const host = mainPreviewHostRef.current?.getBoundingClientRect();
    if (!host || host.width < 80 || host.height < 80) return 100;
    const pad = POSTER_PREVIEW_LAYOUT_PAD_PX;
    const maxW = Math.max(80, host.width - pad * 2);
    const maxH = Math.max(80, host.height - pad * 2);
    const sFill = getPreviewFillScale(previewNaturalSize.w, previewNaturalSize.h, maxW, maxH);
    return getPreviewSliderMinPercent(sFill);
  }, [isPosterPreviewOpen, previewNaturalSize, previewLayoutTick, floatingShellSizePx.w, floatingShellSizePx.h]);

  /** Fit Width：`min(1, maxW/nw)×100`%，与 Z / 点击第二档一致。 */
  const previewFitWidthPercent = useMemo(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return 100;
    const host = mainPreviewHostRef.current?.getBoundingClientRect();
    if (!host || host.width < 80 || host.height < 80) return 100;
    const pad = POSTER_PREVIEW_LAYOUT_PAD_PX;
    const maxW = Math.max(80, host.width - pad * 2);
    const nw = previewNaturalSize.w;
    return Math.min(100, getPreviewScaleCapByViewportWidth(maxW, nw) * 100);
  }, [isPosterPreviewOpen, previewNaturalSize, previewLayoutTick, floatingShellSizePx.w, floatingShellSizePx.h]);

  /** 与 range `max` 一致：Photos 式真实百分比右端固定为 100%，不超过 1:1 原图。 */
  const previewSliderMaxPercent = useMemo(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return 100;
    return Math.max(previewSliderMinPercent, 100);
  }, [isPosterPreviewOpen, previewNaturalSize, previewSliderMinPercent]);

  const previewZoomSliderRange = previewSliderMaxPercent - previewSliderMinPercent;
  /**
   * 仅以滑块百分数判定 Fit 视觉状态：thumb 固定在最左侧、hover 显示 `Fit`。
   * 不再把「图像 contained / !needsPan」视为 Fit；Fit Width 在小图上同样可能 contained，
   * 若把它当成 Fit 会让 thumb 误回到最左端。
   */
  const isPosterPreviewAtFitVisual =
    posterPreviewLayout != null &&
    isNearPreviewZoomPercent(previewSliderPercent, previewSliderMinPercent);
  const previewZoomSliderNorm =
    previewZoomSliderRange > 1e-6
      ? Math.min(
          1,
          Math.max(
            0,
            (previewSliderPercent - previewSliderMinPercent) / previewZoomSliderRange,
          ),
        )
      : 0;

  /** 无可用区间（min≈max）时禁用滑块与 ±。 */
  const isPreviewZoomSliderNoRange = previewZoomSliderRange <= 1e-6;

  previewSliderRangeRef.current = {
    fitPct: previewSliderMinPercent,
    fitWidthPct: previewFitWidthPercent,
  };
  previewSliderInteractionLockedRef.current =
    previewSliderMaxPercent <= previewSliderMinPercent;

  /** 视口变化导致 fit/max 变化时，保持 slider 值落在 `[min, max]`。 */
  useEffect(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return;
    if (isPosterPreviewEnterAnimating) return;
    setPreviewSliderPercent((p) =>
      Math.min(previewSliderMaxPercent, Math.max(previewSliderMinPercent, p)),
    );
  }, [
    isPosterPreviewOpen,
    previewNaturalSize,
    previewSliderMinPercent,
    previewSliderMaxPercent,
    isPosterPreviewEnterAnimating,
  ]);

  /**
   * 选好新本地海报（`pendingPosterUrl` 改变）后，把 thumb 复位到最左侧 fit 位置并清平移：
   * 新图可能与原海报尺寸差异大，旧 zoom 不再有意义；随后 `<img onLoad>` 拿到新尺寸时会再次精准对齐 minPct。
   */
  const lastPendingPosterUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isPosterPreviewOpen) {
      lastPendingPosterUrlRef.current = null;
      return;
    }
    if (!pendingPosterUrl) {
      lastPendingPosterUrlRef.current = null;
      return;
    }
    if (lastPendingPosterUrlRef.current === pendingPosterUrl) return;
    lastPendingPosterUrlRef.current = pendingPosterUrl;
    setPreviewPan({ x: 0, y: 0 });
    setPreviewSliderPercent(previewSliderMinPercent);
  }, [pendingPosterUrl, isPosterPreviewOpen, previewSliderMinPercent]);

  posterPreviewLayoutRef.current = posterPreviewLayout;
  previewSliderPercentRef.current = previewSliderPercent;

  /** 1:1 显示且内容超出可视框时，光标为 zoom-out（Fit Width 仍可拖到 100%，不显示 zoom-out）。 */
  const isPreviewZoomOutCursor = Boolean(
    posterPreviewLayout?.needsPan && posterPreviewLayout.s >= 1 - 1e-6,
  );

  /** 悬停提示：Fit 时显示 Fit，否则显示当前相对原图的实际显示比例。 */
  const previewSliderHoverLabel =
    posterPreviewLayout == null
      ? ''
      : isPosterPreviewAtFitVisual
        ? 'Fit'
        : `${Math.round(posterPreviewLayout.s * 100)}%`;

  /** 预览标题下尺寸行后的 Z 键说明（Fit 与 Fit Width 等效时不显示）。 */
  const posterPreviewZoomHintSuffix = useMemo(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize) return '';
    if (Math.abs(previewFitWidthPercent - previewSliderMinPercent) < 0.5) return '';
    if (isNearPreviewZoomPercent(previewSliderPercent, previewSliderMinPercent)) {
      return ', Press Z to Zoom in';
    }
    if (isNearPreviewZoomPercent(previewSliderPercent, previewFitWidthPercent)) {
      return ', Press Z to Zoom out';
    }
    return '';
  }, [
    isPosterPreviewOpen,
    previewNaturalSize,
    previewFitWidthPercent,
    previewSliderMinPercent,
    previewSliderPercent,
  ]);
  const posterPreviewZoomHintText = posterPreviewZoomHintSuffix.replace(/^, /, '');
  const posterPreviewFullToolbarLabel =
    previewNaturalSize && posterPreviewMovie
      ? `${previewNaturalSize.w} × ${previewNaturalSize.h}, ${inferPosterImageFormatLabel(
          posterPreviewMovie.posterUrl,
        )}${posterPreviewZoomHintSuffix}`
      : '';

  useLayoutEffect(() => {
    if (!isPosterPreviewOpen || !previewNaturalSize || !posterPreviewMovie) {
      setPreviewToolbarMetrics(null);
      return;
    }

    const toolbar = previewToolbarRef.current;
    const left = previewToolbarLeftRef.current;
    const right = previewToolbarRightRef.current;
    const fullLabel = previewToolbarFullLabelMeasureRef.current;
    const hintLabel = previewToolbarHintMeasureRef.current;
    if (!toolbar || !left || !right || !fullLabel || !hintLabel) return;

    const safeGapPx = 16;
    let raf = 0;
    const measure = () => {
      const toolbarRect = toolbar.getBoundingClientRect();
      const leftRect = left.getBoundingClientRect();
      const rightRect = right.getBoundingClientRect();
      const next = {
        toolbarW: toolbarRect.width,
        leftSafe: Math.max(0, leftRect.right - toolbarRect.left + safeGapPx),
        rightSafe: Math.max(0, toolbarRect.right - rightRect.left + safeGapPx),
        fullTextW: fullLabel.getBoundingClientRect().width,
      };
      setPreviewToolbarMetrics((prev) =>
        prev &&
        Math.abs(prev.toolbarW - next.toolbarW) < 0.5 &&
        Math.abs(prev.leftSafe - next.leftSafe) < 0.5 &&
        Math.abs(prev.rightSafe - next.rightSafe) < 0.5 &&
        Math.abs(prev.fullTextW - next.fullTextW) < 0.5
          ? prev
          : next,
      );
    };
    const scheduleMeasure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };

    measure();
    const resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(toolbar);
    resizeObserver.observe(left);
    resizeObserver.observe(right);
    resizeObserver.observe(fullLabel);
    resizeObserver.observe(hintLabel);
    window.addEventListener('resize', scheduleMeasure);

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [
    isPosterPreviewOpen,
    previewNaturalSize,
    posterPreviewMovie,
    posterPreviewFullToolbarLabel,
    posterPreviewZoomHintText,
  ]);

  const previewToolbarAvailableTextW = previewToolbarMetrics
    ? Math.max(0, previewToolbarMetrics.toolbarW - previewToolbarMetrics.leftSafe - previewToolbarMetrics.rightSafe)
    : 0;
  const isPreviewToolbarCenterSafe = previewToolbarMetrics
    ? previewToolbarMetrics.toolbarW / 2 - previewToolbarMetrics.fullTextW / 2 >= previewToolbarMetrics.leftSafe &&
      previewToolbarMetrics.toolbarW / 2 + previewToolbarMetrics.fullTextW / 2 <=
        previewToolbarMetrics.toolbarW - previewToolbarMetrics.rightSafe
    : true;
  const isPreviewToolbarInfoConstrained = Boolean(previewToolbarMetrics && !isPreviewToolbarCenterSafe);
  const isPreviewToolbarInfoCompact = Boolean(
    isPreviewToolbarInfoConstrained &&
      posterPreviewZoomHintText &&
      previewToolbarMetrics &&
      previewToolbarMetrics.fullTextW > previewToolbarAvailableTextW,
  );
  const posterPreviewToolbarInfoClassName = isPreviewToolbarInfoConstrained
    ? 'pointer-events-none absolute top-1/2 z-0 m-0 -translate-y-1/2 truncate text-center text-[13px] font-medium leading-5 text-white/40 tabular-nums'
    : 'pointer-events-none absolute left-1/2 top-1/2 z-0 m-0 max-w-[min(90%,36rem)] -translate-x-1/2 -translate-y-1/2 truncate text-center text-[13px] font-medium leading-5 text-white/40 tabular-nums';
  const posterPreviewToolbarInfoStyle = isPreviewToolbarInfoConstrained && previewToolbarMetrics
    ? {
        left: previewToolbarMetrics.leftSafe,
        right: previewToolbarMetrics.rightSafe,
      }
    : undefined;

  /** 无缩放区间（max≤min）时锁定 Fit↔最大 控件。 */
  const isPreviewZoomSliderLocked = previewSliderMaxPercent <= previewSliderMinPercent;

  /**
   * 海报预览内已选本地图、等待底部 Apply / Cancel 期间：仅锁定可能丢弃当前选图的关闭类入口
   * （顶栏 Back / Upload Poster、背景点击、ESC、shell 点击关浮层），
   * 不锁定缩放交互（slider / FIT / 100% / 鼠标点击缩放 / 拖拽 / 滚轮平移 / Z 键）。
   */
  const isAwaitingPosterApplyConfirm = Boolean(
    isPosterPreviewOpen &&
      isScopedPosterUploadOpen &&
      pendingPosterUrl &&
      !isPosterApplying,
  );

  /** Info / Film DNA 模式：与待 Apply 一致，侧栏遮罩、顶栏 Back/缩放/上传等锁态。 */
  const isPosterPreviewSubModeActive = isInfoMode || isFilmDnaOpen;

  /** Film DNA ready but tree has no related nodes (empty graph). */
  const isFilmDnaEmpty =
    filmDnaStatus === 'ready' &&
    filmDnaTree != null &&
    !filmDnaTree.left?.length &&
    !filmDnaTree.right?.length &&
    !filmDnaTree.seriesPrevious?.length &&
    !filmDnaTree.seriesNext?.length;

  /** Info / Film DNA 或与待 Apply 一致：侧栏遮罩、顶栏 Back/缩放/上传、背景点按关闭等同锁态。 */
  const isPosterPreviewChromeLocked =
    isPosterPreviewEnterAnimating || isAwaitingPosterApplyConfirm || isPosterPreviewSubModeActive;

  /** 锁定或 min=max 时禁用滑块与 ±；Info / Film DNA 模式下亦禁用。 */
  const isPreviewZoomSliderDisabled =
    isPreviewZoomSliderLocked || isPreviewZoomSliderNoRange;
  const isPosterPreviewZoomControlsDisabled =
    isPosterPreviewEnterAnimating ||
    isPreviewZoomSliderDisabled ||
    isPosterPreviewSubModeActive ||
    (isPosterPreviewOpen && isPreviewTrailerPlaying) ||
    isVhs3dOpen;

  /** 主内容区内全屏浮层：海报预览或预告片（与侧栏/顶栏分离）。 */
  const isTrailerOverlayInMain = Boolean(selectedMovie && modalMode === 'trailer');
  /**
   * 海报 Preview 本身不再把整条侧栏 inert：Genre / Year / Rating 要保持原色，评分和 Play 还要能点。
   * Trailer 播放中重新走现行 dim（inert）。
   */
  const isBackgroundInert =
    isTrailerOverlayInMain ||
    (isPosterPreviewOpen && isPreviewTrailerPlaying) ||
    isInfoMode ||
    isFilmDnaOpen ||
    isAddModalOpen ||
    isEditTrailerModalOpen;
  /**
   * All Films、Recently Added 与筛选 Clear 在 Preview 里维持现行 dim。
   * 搜索在 Preview 中可用；Trailer 播放或侧栏 inert 时再 disable。
   */
  const isPreviewLibraryChromeDimmed = isBackgroundInert || isPosterPreviewOpen;
  /**
   * Preview 搜索不可用：Trailer 播放、Info / Film DNA、以及其它让侧栏 inert 的状态。
   * 现行基线没有独立的 VHS 3D 表面；若日后该模式走 inert / 播放锁，搜索会一起关掉。
   */
  const isPreviewSearchDisabled =
    isPosterPreviewOpen && (isBackgroundInert || isPreviewTrailerPlaying || isVhs3dOpen);
  const isSidebarSearchInactive = isPosterPreviewOpen
    ? isPreviewSearchDisabled
    : isBackgroundInert;
  const sidebarSearchValue = isPosterPreviewOpen ? previewSearchQuery : searchQuery;
  const previewSearchResults = useMemo(
    () =>
      isPosterPreviewOpen
        ? filterMoviesByLibraryTitleSearch(movies, previewSearchQuery)
        : [],
    [isPosterPreviewOpen, movies, previewSearchQuery],
  );
  const showPreviewSearchDropdown =
    isPosterPreviewOpen &&
    !isPreviewSearchDisabled &&
    previewSearchDropdownOpen &&
    previewSearchQuery.length > 0;
  /** 侧栏收拢读片库里的最新评分，不读打开预览时的快照。 */
  const previewSidebarMovie = useMemo(() => {
    if (!isPosterPreviewOpen || !posterPreviewMovie) return null;
    return movies.find((movie) => movie.id === posterPreviewMovie.id) ?? posterPreviewMovie;
  }, [isPosterPreviewOpen, movies, posterPreviewMovie]);
  const isPreviewSidebarCollapsed = previewSidebarMovie != null;
  const previewVhsSleeve = previewSidebarMovie
    ? findVhsSleeve(previewSidebarMovie.title, previewSidebarMovie.year)
    : null;
  useEffect(() => {
    if (isVhs3dOpen && !previewVhsSleeve) setIsVhs3dOpen(false);
  }, [isVhs3dOpen, previewVhsSleeve]);
  useEffect(() => {
    if (!isPreviewSearchDisabled) return;
    setPreviewSearchDropdownOpen(false);
  }, [isPreviewSearchDisabled]);
  useEffect(() => {
    if (!isPosterPreviewOpen) {
      setPreviewSearchQuery('');
      setPreviewSearchDropdownOpen(false);
      setPreviewSearchHighlight(0);
    }
  }, [isPosterPreviewOpen]);
  useEffect(() => {
    setPreviewSearchHighlight(0);
  }, [previewSearchQuery]);
  useEffect(() => {
    if (!showPreviewSearchDropdown) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = previewSearchRootRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      setPreviewSearchDropdownOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [showPreviewSearchDropdown]);
  /**
   * Preview 搜索点选：同片只收起并清空；换片则原地切换 Preview，不重播进入动画。
   *
   * @param movie 结果中的影片
   */
  const jumpPreviewSearchToMovie = (movie: Movie) => {
    setPreviewSearchQuery('');
    setPreviewSearchDropdownOpen(false);
    setPreviewSearchHighlight(0);
    if (!posterPreviewMovie || posterPreviewMovie.id === movie.id) return;
    setPosterPreviewMovie(movie);
    setPreviewPosterLiveSrc('');
    setPreviewPan({ x: 0, y: 0 });
    setIsPreviewDragging(false);
    if (movieLibraryItemElsRef.current.has(movie.id)) {
      setPendingScrollMovieId(movie.id);
    }
    const supabase = supabaseRef.current;
    if (supabase && !detailsRequestedRef.current.has(movie.id)) {
      detailsRequestedRef.current.add(movie.id);
      void loadPublicMovieDetails(supabase, movie.id)
        .then((details) => {
          if (!details) return;
          setMovies((prev) => prev.map((item) => (item.id === movie.id ? { ...item, ...details } : item)));
          setPosterPreviewMovie((prev) => (prev?.id === movie.id ? { ...prev, ...details } : prev));
          setSelectedMovie((prev) => (prev?.id === movie.id ? { ...prev, ...details } : prev));
        })
        .catch((err) => {
          detailsRequestedRef.current.delete(movie.id);
          console.warn('movie details failed:', err);
        });
    }
  };
  const sidebarFlipNodesRef = useRef(new Map<string, HTMLDivElement>());
  const sidebarFlipTopsRef = useRef(new Map<string, number>());
  const setGenreFlipNode = useCallback((node: HTMLDivElement | null) => {
    if (node) sidebarFlipNodesRef.current.set('genre', node);
    else sidebarFlipNodesRef.current.delete('genre');
  }, []);
  const setYearFlipNode = useCallback((node: HTMLDivElement | null) => {
    if (node) sidebarFlipNodesRef.current.set('year', node);
    else sidebarFlipNodesRef.current.delete('year');
  }, []);
  const setRatingsFlipNode = useCallback((node: HTMLDivElement | null) => {
    if (node) sidebarFlipNodesRef.current.set('ratings', node);
    else sidebarFlipNodesRef.current.delete('ratings');
  }, []);
  useLayoutEffect(() => {
    playSidebarSectionFlip(sidebarFlipNodesRef.current, sidebarFlipTopsRef.current, {
      reducedMotion: prefersSidebarFilterReducedMotion,
    });
  }, [isPreviewSidebarCollapsed, prefersSidebarFilterReducedMotion]);
  const genreMixMockEnabled = isGenreMixMockEnabled(
    typeof window === 'undefined' ? null : window.location,
    typeof window === 'undefined' ? null : window.localStorage,
  );
  const previewGenreDisplay = useMemo(
    () =>
      previewSidebarMovie
        ? previewGenreRows({
            genres: uniqueNormalizedGenreLabels(previewSidebarMovie.genre),
            genreMix: previewSidebarMovie.genreMix,
            mockEnabled: genreMixMockEnabled,
          })
        : [],
    [genreMixMockEnabled, previewSidebarMovie],
  );
  const isDestructiveConfirmationOpen = Boolean(deleteMovieConfirm);
  /**
   * 预告片播放或 Add Movie 弹窗打开时锁定主工具栏（Grid/List、海报尺寸、编辑/新增），
   * 用户需先完成浮层内任务或关闭弹窗。
   */
  const mainLibraryToolbarLockReason = isTrailerOverlayInMain
    ? 'Trailer playing'
    : deleteMovieConfirm
      ? 'Finish delete confirmation first'
      : isAddModalOpen
        ? 'Finish Add Film first'
        : null;
  const isLibraryStartupToolbarLocked = !isMoviesHydrated;
  const isSidebarToggleDisabled =
    isBackgroundInert || isPosterPreviewOpen || isLibraryStartupToolbarLocked;
  const isLibraryToolbarLocked =
    mainLibraryToolbarLockReason != null || isLibraryStartupToolbarLocked;
  /** 加载期仅锁定 Grid/List/编辑/海报尺，Add Film 仍可用。 */
  const libraryToolbarLockTooltip = isLibraryStartupToolbarLocked
    ? 'Library loading'
    : mainLibraryToolbarLockReason;
  /** 编辑库（含删除入口）期间禁用 Add Movie，避免与删片流程并行。 */
  const isAddMovieToolbarDisabled =
    mainLibraryToolbarLockReason != null || isEditing;
  /**
   * 主片库滚动容器是否在叠层打开时改为 overflow-hidden。
   * 预告片/海报预览叠层已在宿主上拦截 wheel；改 overflow 会使 List View `scrollTop` 归零。
   */
  const isMainLibraryScrollOverflowLocked =
    isAddModalOpen || Boolean(deleteMovieConfirm);

  /**
   * List View：表头固定在滚动区外，仅行列表使用 `filmbase-scrollbar`（Grid / 加载态仍用外层滚动）。
   */
  const isListViewRowsScrollSplit = viewMode === 'list' && isMoviesHydrated;
  const posterSizeLevelIndex = nearestPosterSizeLevelIndex(posterSizeLevels, posterSize);
  const posterSizeSliderSegmentCount = Math.max(1, posterSizeLevels.length - 1);
  const posterSizeSliderSegmentWidthPx =
    GRID_POSTER_SIZE_SLIDER_SEGMENT_W_PX;
  const posterSizeSliderTrackWidthPx =
    posterSizeSliderSegmentCount * GRID_POSTER_SIZE_SLIDER_SEGMENT_W_PX +
    (posterSizeSliderSegmentCount - 1) * GRID_POSTER_SIZE_SLIDER_SEGMENT_GAP_PX;
  const isPosterSizeControlDisabled = viewMode === 'list' || isLibraryToolbarLocked;

  /**
   * 仅在 Poster View 测量实际网格宽度；List View 保留最后一组安全刻度与拇指位置。
   * 宽度无效或只能产生一个布局时不覆盖现有刻度，避免渲染损坏的零段 slider。
   */
  useLayoutEffect(() => {
    if (!isMoviesHydrated || viewMode !== 'grid') return;
    const grid = posterGridRef.current;
    if (!grid) return;

    return observeGridContentWidthPx(grid, (widthPx) => {
      syncPosterSizeLevelsFromGridWidth(widthPx, { preserveUserPosterSize: true });
    });
  }, [
    viewMode,
    isMoviesHydrated,
    isListViewRowsScrollSplit,
    isSidebarOpen,
    windowMode,
    floatingShellSizePx.w,
    desktopViewportPx.w,
    syncPosterSizeLevelsFromGridWidth,
  ]);

  const listScrollbarTrackHeight = Math.max(
    0,
    listScrollbarMetrics.clientHeight - LIST_VIEW_TABLE_HEADER_HEIGHT_PX,
  );
  const listScrollbarThumbHeight = Math.min(
    listScrollbarTrackHeight,
    Math.max(
      24,
      (listScrollbarMetrics.clientHeight / listScrollbarMetrics.scrollHeight) *
        listScrollbarTrackHeight,
    ),
  );
  const listScrollbarThumbTranslateY =
    listScrollbarMetrics.scrollHeight > listScrollbarMetrics.clientHeight
      ? (listScrollbarMetrics.scrollTop /
          (listScrollbarMetrics.scrollHeight - listScrollbarMetrics.clientHeight)) *
        (listScrollbarTrackHeight - listScrollbarThumbHeight)
      : 0;
  const listScrollbarMaxScrollTop = Math.max(
    0,
    listScrollbarMetrics.scrollHeight - listScrollbarMetrics.clientHeight,
  );
  const listScrollbarThumbTravel = Math.max(
    0,
    listScrollbarTrackHeight - listScrollbarThumbHeight,
  );

  const handleListScrollbarTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const container = mainLibraryScrollRef.current;
      if (!container || listScrollbarThumbTravel <= 0) return;

      e.preventDefault();
      const trackRect = e.currentTarget.getBoundingClientRect();
      const nextThumbTop = Math.max(
        0,
        Math.min(
          listScrollbarThumbTravel,
          e.clientY - trackRect.top - listScrollbarThumbHeight / 2,
        ),
      );
      container.scrollTop =
        (nextThumbTop / listScrollbarThumbTravel) * listScrollbarMaxScrollTop;
    },
    [listScrollbarMaxScrollTop, listScrollbarThumbHeight, listScrollbarThumbTravel],
  );

  const handleListScrollbarThumbPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const container = mainLibraryScrollRef.current;
      if (!container || listScrollbarThumbTravel <= 0) return;

      e.preventDefault();
      e.stopPropagation();
      listScrollbarDragCleanupRef.current?.();
      setIsListScrollbarDragging(true);
      listScrollbarDragRef.current = {
        pointerId: e.pointerId,
        startClientY: e.clientY,
        startScrollTop: container.scrollTop,
        maxScrollTop: listScrollbarMaxScrollTop,
        thumbTravel: listScrollbarThumbTravel,
      };

      const onPointerMove = (event: PointerEvent) => {
        const drag = listScrollbarDragRef.current;
        const scrollContainer = mainLibraryScrollRef.current;
        if (!drag || drag.pointerId !== event.pointerId || !scrollContainer) return;

        event.preventDefault();
        scrollContainer.scrollTop =
          drag.startScrollTop +
          ((event.clientY - drag.startClientY) / drag.thumbTravel) * drag.maxScrollTop;
      };

      const finishDrag = (event: PointerEvent) => {
        if (listScrollbarDragRef.current?.pointerId !== event.pointerId) return;
        listScrollbarDragCleanupRef.current?.();
      };

      const cleanup = () => {
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', finishDrag);
        document.removeEventListener('pointercancel', finishDrag);
        listScrollbarDragRef.current = null;
        listScrollbarDragCleanupRef.current = null;
        setIsListScrollbarDragging(false);
      };

      listScrollbarDragCleanupRef.current = cleanup;
      document.addEventListener('pointermove', onPointerMove, { passive: false });
      document.addEventListener('pointerup', finishDrag);
      document.addEventListener('pointercancel', finishDrag);
    },
    [listScrollbarMaxScrollTop, listScrollbarThumbTravel],
  );

  useEffect(() => () => listScrollbarDragCleanupRef.current?.(), []);

  useLayoutEffect(() => {
    if (!isListViewRowsScrollSplit) return;

    let rafId = 0;
    const scheduleSync = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        syncListScrollbarMetrics(mainLibraryScrollRef.current);
      });
    };

    scheduleSync();
    window.addEventListener('resize', scheduleSync);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleSync);
    };
  }, [isListViewRowsScrollSplit, filteredMovies, syncListScrollbarMetrics]);

  const isLibraryPageScrollBlocked =
    isPosterPreviewOpen ||
    Boolean(selectedMovie) ||
    isAddModalOpen ||
    Boolean(deleteMovieConfirm) ||
    isEditTrailerModalOpen ||
    isSortDropdownOpen;

  const handleFilmBasePointerDownFocus = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      if (!isMoviesHydrated) startLibraryLoadingSound();

      const target = e.target;
      if (!(target instanceof Element)) return;

      const focusable = target.closest(
        'input, textarea, select, button, a[href], iframe, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable === e.currentTarget) {
        e.currentTarget.focus({ preventScroll: true });
      }
    },
    [isMoviesHydrated, startLibraryLoadingSound],
  );

  const handleLibraryPageKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'PageDown' && e.key !== 'PageUp') return;
      if (isLibraryPageScrollBlocked) return;

      const target = e.target;
      if (!(target instanceof Element) || !e.currentTarget.contains(target)) return;
      if (
        target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
        )
      ) {
        return;
      }

      const container = mainLibraryScrollRef.current;
      if (!container) return;

      e.preventDefault();
      container.scrollBy({
        top: container.clientHeight * 0.85 * (e.key === 'PageDown' ? 1 : -1),
        behavior: 'smooth',
      });
    },
    [isLibraryPageScrollBlocked],
  );

  /** 桌面恢复图标：常驻挂载；仅在关闭/最小化且非缩小、非恢复过渡时可点击（见下方 `interactive`）。 */
  const isDesktopRestoreInteractive =
    (windowMode === 'closed' || windowMode === 'minimized') &&
    restorePaintPhase === 'idle' &&
    !minimizeAnimating;

  const isFullscreenLayout = windowMode === 'fullscreen';

  /**
   * 稳定全屏无内描边；进出全屏 FLIP 四相位与 `open` 态保持 `.filmbase-inner-window-stroke` 挂载，
   * 随 `border-radius` 继承圆角，动画结束进入稳定全屏后再移除。
   */
  const showFilmbaseInnerWindowStroke =
    windowMode !== 'fullscreen' || filmbaseFullscreenShellAnim !== null;

  const filmbaseShellZ =
    restorePaintPhase !== 'idle'
      ? 'z-[70]'
      : isFullscreenLayout
        ? 'z-[90]'
        : 'z-[50]';

  const filmbaseShellPointerEvents =
    windowMode === 'closed' ||
    (windowMode === 'minimized' && restorePaintPhase === 'idle')
      ? 'pointer-events-none'
      : 'pointer-events-auto';

  let shellTransform: string | undefined;
  let shellOpacity = 1;
  let shellVisibility: 'visible' | 'hidden' = 'visible';
  let shellTransition: string | undefined;

  if (isFullscreenLayout) {
    shellOpacity = 1;
    shellVisibility = 'visible';
    shellTransition = undefined;
    shellTransform = undefined;
  } else if (windowMode === 'closed') {
    shellOpacity = 0;
    shellVisibility = 'hidden';
    shellTransition = 'none';
    shellTransform = undefined;
  } else if (restorePaintPhase === 'restore-pre') {
    shellOpacity = 1;
    shellVisibility = 'visible';
    shellTransform = FILMBASE_MINIMIZED_TRANSFORM;
    shellTransition = 'none';
  } else if (restorePaintPhase === 'restore-animate') {
    shellOpacity = 1;
    shellVisibility = 'visible';
    shellTransform = 'translate3d(0, 0, 0) scale(1)';
    shellTransition = `transform ${FILMBASE_MINIMIZE_TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  } else if (minimizeAnimating) {
    shellOpacity = 1;
    shellVisibility = 'visible';
    shellTransform = FILMBASE_MINIMIZED_TRANSFORM;
    shellTransition = `transform ${FILMBASE_MINIMIZE_TRANSITION_MS}ms cubic-bezier(0.33, 1, 0.25, 1)`;
  } else if (windowMode === 'minimized') {
    shellOpacity = 0;
    shellVisibility = 'hidden';
    shellTransition = 'none';
    shellTransform = FILMBASE_MINIMIZED_TRANSFORM;
  } else {
    shellOpacity = 1;
    shellVisibility = 'visible';
    shellTransition = undefined;
    shellTransform = undefined;
  }

  const shellWillChange: React.CSSProperties['willChange'] =
    filmbaseFullscreenShellAnim?.phase === 'enter-expand' ||
    filmbaseFullscreenShellAnim?.phase === 'exit-shrink'
      ? 'left, top, width, height, border-radius'
      : isFullscreenLayout || minimizeAnimating || restorePaintPhase !== 'idle'
        ? isFullscreenLayout
          ? undefined
          : ('transform' as const)
        : undefined;

  const trafficChromeBusy = minimizeAnimating || restorePaintPhase !== 'idle';

  const trafficLightsDisabled =
    trafficChromeBusy ||
    windowMode === 'closed' ||
    windowMode === 'minimized';

  /** 顶部 chrome 区域拖拽窗口（非全屏 `open`）。 */
  const canDragFilmbaseChrome =
    windowMode === 'open' && !isFullscreenLayout && !trafficChromeBusy;

  /** 右下角调整外壳尺寸（非全屏、非嵌入 iframe；与拖拽可用性一致）。 */
  const canResizeFilmbaseShell = canDragFilmbaseChrome && !detectEmbeddedInIframe();

  /** 模拟全屏布局：相对当前视口/ifame 铺满（非浏览器 Fullscreen API）。 */
  const filmbaseFullscreenShellStyle: React.CSSProperties = {
    position: 'fixed',
    inset: 0,
    width: '100vw',
    height: '100vh',
    maxWidth: 'none',
    maxHeight: 'none',
    transform: 'none',
    borderRadius: 0,
    boxSizing: 'border-box',
    boxShadow: 'none',
    outline: 'none',
    border: 'none',
    zIndex: 90,
  };

  const fullscreenGeom = filmbaseFullscreenShellAnim;

  /** 外壳最终 `style`：非全屏 / 模拟全屏 / FLIP 进出场时的几何与投影。 */
  const filmbaseShellStyle: React.CSSProperties = (() => {
    const baseOpacity = shellOpacity;
    const baseVisibility = shellVisibility;

    const exitShrinkShared: React.CSSProperties = {
      position: 'fixed',
      transform: 'none',
      outline: 'none',
      border: 'none',
      boxSizing: 'border-box',
      maxWidth: 'none',
      maxHeight: 'none',
      overflow: 'hidden',
      zIndex: 90,
      boxShadow: FILMBASE_NONFULLSCREEN_OUTER_BOX_SHADOW,
    };

    if (fullscreenGeom?.phase === 'exit-shrink') {
      return {
        ...exitShrinkShared,
        left: fullscreenGeom.to.left,
        top: fullscreenGeom.to.top,
        width: fullscreenGeom.to.width,
        height: fullscreenGeom.to.height,
        borderRadius: 27,
        ...filmbaseFullscreenGeomTransitionCss(),
        opacity: baseOpacity,
        visibility: baseVisibility,
        willChange: shellWillChange,
      };
    }

    if (fullscreenGeom?.phase === 'exit-from-full') {
      return {
        ...filmbaseFullscreenShellStyle,
        transition: 'none',
        opacity: baseOpacity,
        visibility: baseVisibility,
        willChange: shellWillChange,
      };
    }

    if (fullscreenGeom?.phase === 'enter-snap') {
      return {
        ...exitShrinkShared,
        left: fullscreenGeom.rect.left,
        top: fullscreenGeom.rect.top,
        width: fullscreenGeom.rect.width,
        height: fullscreenGeom.rect.height,
        borderRadius: 27,
        transition: 'none',
        opacity: baseOpacity,
        visibility: baseVisibility,
        willChange: undefined,
      };
    }

    if (fullscreenGeom?.phase === 'enter-expand') {
      return {
        position: 'fixed',
        left: 0,
        top: 0,
        width: '100vw',
        height: '100vh',
        borderRadius: 0,
        transform: 'none',
        outline: 'none',
        border: 'none',
        boxSizing: 'border-box',
        boxShadow: 'none',
        maxWidth: 'none',
        maxHeight: 'none',
        overflow: 'hidden',
        zIndex: 90,
        ...filmbaseFullscreenGeomTransitionCss(),
        opacity: baseOpacity,
        visibility: baseVisibility,
        willChange: shellWillChange,
      };
    }

    if (isFullscreenLayout) {
      return {
        ...filmbaseFullscreenShellStyle,
        opacity: baseOpacity,
        visibility: baseVisibility,
        willChange: shellWillChange,
      };
    }

    return {
      ...FILMBASE_NONFULLSCREEN_SHELL_DECORATION,
      boxSizing: 'border-box',
      width: '100%',
      height: '100%',
      minHeight: 0,
      minWidth: 0,
      transformOrigin: '50% 100%',
      ...(shellTransform ? { transform: shellTransform } : {}),
      opacity: shellOpacity,
      visibility: shellVisibility,
      transition: shellTransition,
      willChange: shellWillChange,
    };
  })();

  return (
    <div className="relative h-screen w-screen max-h-none max-w-none bg-[#000] antialiased font-sans overflow-hidden">
      {/* 壁纸常驻底层：最小化缩小过程中即可透出，无需等到 windowMode === minimized */}
      <div
        className="filmbase-desktop-wallpaper pointer-events-none absolute inset-0 z-[20]"
        aria-hidden
      >
        <img
          draggable={false}
          src={DESKTOP_WALLPAPER_SRC}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover select-none"
          decoding="async"
        />
      </div>

      {/* 恢复图标常驻：z-[40] 低于窗口壳 z-[50]，默认被遮住；缩小动画露出壁纸时可同时看到图标 */}
      <div
        className={`filmbase-desktop-restore-layer absolute inset-0 z-[40] ${
          isDesktopRestoreInteractive ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        aria-hidden={false}
        onClick={() => setDesktopIconSelectionState('idle')}
      >
        <DesktopFilmbaseRestoreButton
          onRestore={handleDesktopRestoreFilmbase}
          selectionState={desktopIconSelectionState}
          onSelectionStateChange={setDesktopIconSelectionState}
          interactive={isDesktopRestoreInteractive}
        />
      </div>

      <FilmbaseWindowShellMount
        fullscreen={isFullscreenLayout}
        dragOffset={floatingWindowDragOffset}
        shellSizePx={floatingShellSizePx}
      >
      <div
        ref={filmbaseWindowShellRef}
        className={`filmbase-window-shell relative flex flex-col overflow-hidden ${
          isFullscreenLayout ? 'rounded-none max-h-none max-w-none' : `h-full w-full max-h-none max-w-none min-h-0 ${filmbaseShellZ}`
        } ${filmbaseShellPointerEvents} focus:outline-none`}
        style={filmbaseShellStyle}
        tabIndex={0}
        onPointerDownCapture={handleFilmBasePointerDownFocus}
        onKeyDown={handleLibraryPageKeyDown}
        onTransitionEnd={handleFilmbaseShellTransitionEnd}
      >
      {/* Viewport: Acts as the desktop background */}
      {/* The macOS Window Container */}
      <div className="macos-window w-full h-full bg-[#050505] text-[#E0E0E0] flex flex-col relative selection:bg-[#FFD700] selection:text-[#050505]">
        {canDragFilmbaseChrome ? (
          <div
            className="filmbase-window-drag-handle absolute inset-x-0 top-0 z-[190] h-11 cursor-default touch-none select-none bg-transparent"
            aria-hidden
            onPointerDown={handleFilmbaseChromeDragPointerDown}
          />
        ) : null}

        {canResizeFilmbaseShell
          ? FILMBASE_SHELL_RESIZE_HANDLES.map(({ edge, className, title }) => (
              <div
                key={edge}
                className={className}
                aria-label={title}
                title={title}
                onPointerDown={(e) => beginFloatingShellResizeSession(e, edge)}
              />
            ))
          : null}

        {/* 共享公共片单写操作错误：固定在顶部居中、自动消失，不影响列表/详情布局 */}
        <AnimatePresence>
          {libraryActionError ? (
            <motion.div
              key="library-action-error-toast"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="pointer-events-none absolute left-1/2 top-3 z-[300] -translate-x-1/2"
              role="status"
              aria-live="polite"
            >
              <div className="pointer-events-auto flex items-center gap-2 rounded-md border border-red-400/40 bg-red-900/85 px-3 py-1.5 text-[12px] font-medium text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-sm">
                <span className="truncate max-w-[60vw]">{libraryActionError}</span>
                <button
                  type="button"
                  onClick={() => setLibraryActionError(null)}
                  className="ml-1 rounded-sm p-0.5 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Dismiss error"
                >
                  <X size={12} />
                </button>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="flex h-full w-full overflow-hidden relative">
          {/* Window Controls & Sidebar Toggle (Absolute Layer) */}
      <div
        className="absolute left-0 top-[6px] z-[200] flex h-10 cursor-default items-center gap-3 pl-5 pr-2"
        onMouseEnter={() => {
          if (isFullscreenLayout) setFullscreenTrafficReveal(true);
        }}
        onMouseLeave={() => {
          if (isFullscreenLayout) setFullscreenTrafficReveal(false);
        }}
        onPointerDownCapture={
          isBackgroundInert || isPosterPreviewOpen ? undefined : onShellPointerDownCloseScopedOverlays
        }
      >
        <div
          className={`flex items-center gap-2 transition-opacity duration-150 ease-out ${
            isFullscreenLayout && !fullscreenTrafficReveal
              ? 'pointer-events-none opacity-0'
              : 'opacity-100'
          }`}
          onPointerEnter={() => setTrafficLightsHovered(true)}
          onPointerLeave={() => setTrafficLightsHovered(false)}
        >
          <TrafficLightButton
            label="Close window"
            defaultSrc="/icons/traffic-close.svg"
            hoverSrc="/icons/traffic-close-hover.svg"
            pressedSrc="/icons/traffic-close-pressed.svg"
            disabledSrc={
              isDestructiveConfirmationOpen ? '/icons/traffic-light-inactive.svg' : undefined
            }
            onClick={handleTrafficClose}
            disabled={trafficLightsDisabled || isDestructiveConfirmationOpen}
            groupHovered={trafficLightsHovered}
          />
          <TrafficLightButton
            label="Minimize window"
            defaultSrc="/icons/traffic-minimize.svg"
            hoverSrc="/icons/traffic-minimize-hover.svg"
            pressedSrc="/icons/traffic-minimize-pressed.svg"
            disabledSrc={
              windowMode === 'fullscreen' ? '/icons/traffic-minimize-disabled.svg' : undefined
            }
            onClick={handleTrafficMinimize}
            disabled={trafficLightsDisabled || windowMode === 'fullscreen'}
            groupHovered={trafficLightsHovered}
          />
          <TrafficLightButton
            label={isFullscreenLayout ? 'Exit fullscreen' : 'Fullscreen window'}
            defaultSrc="/icons/traffic-fullscreen.svg"
            hoverSrc={
              isFullscreenLayout
                ? '/icons/traffic-fullscreen-exit-hover.svg'
                : '/icons/traffic-fullscreen-hover.svg'
            }
            pressedSrc={
              isFullscreenLayout
                ? '/icons/traffic-fullscreen-exit-pressed.svg'
                : '/icons/traffic-fullscreen-pressed.svg'
            }
            onClick={handleTrafficFullscreen}
            disabled={trafficLightsDisabled || filmbaseFullscreenShellAnim !== null}
            groupHovered={trafficLightsHovered}
          />
        </div>
        <button
          type="button"
          onClick={() => {
            if (isSidebarToggleDisabled) return;
            setIsSidebarOpen(!isSidebarOpen);
          }}
          className={`group/togglesidebar relative p-1.5 rounded-md ${
            isSidebarToggleDisabled
              ? 'cursor-not-allowed hover:bg-transparent'
              : 'cursor-default text-white/40 hover:text-white hover:bg-white/5'
          } ${isFullscreenLayout ? '' : 'transition-colors'}`}
          disabled={isSidebarToggleDisabled}
          tabIndex={isSidebarToggleDisabled ? -1 : 0}
          aria-disabled={isSidebarToggleDisabled}
          title={isLibraryStartupToolbarLocked ? 'Library loading' : 'Toggle Sidebar'}
          aria-label="Toggle sidebar"
          style={
            isFullscreenLayout
              ? {
                  transform: fullscreenTrafficReveal
                    ? 'translateX(0)'
                    : `translateX(-${FULLSCREEN_SIDEBAR_TOGGLE_ALIGN_SHIFT_PX}px)`,
                  transition:
                    'transform 300ms cubic-bezier(0.33, 1, 0.25, 1), color 150ms ease-out, background-color 150ms ease-out',
                }
              : undefined
          }
        >
          <img draggable={false}
            src="/icons/toggle-sidebar.svg"
            alt=""
            width={20}
            height={20}
            className={`pointer-events-none block h-[20px] w-[20px] transition-opacity ${
              isSidebarToggleDisabled
                ? 'opacity-[0.375]'
                : 'opacity-100 group-hover/togglesidebar:opacity-0'
            }`}
            decoding="async"
            aria-hidden
          />
          <img draggable={false}
            src="/icons/toggle-sidebar-hover.svg"
            alt=""
            width={20}
            height={20}
            className={`pointer-events-none absolute left-1/2 top-1/2 h-[20px] w-[20px] -translate-x-1/2 -translate-y-1/2 transition-opacity ${
              isSidebarToggleDisabled
                ? 'opacity-0'
                : 'opacity-0 group-hover/togglesidebar:opacity-100'
            }`}
            decoding="async"
            aria-hidden
          />
        </button>
      </div>

      {/* Sidebar */}
	      <aside
          className={`${isSidebarOpen ? 'w-[223px] border-r' : 'w-0 border-r-0'} flex h-full min-h-0 flex-col border-white/5 sidebar-gradient transition-all duration-300 ease-in-out overflow-hidden flex-shrink-0 relative z-10 ${
            isBackgroundInert ? 'pointer-events-none cursor-default' : ''
          }`}
          inert={isBackgroundInert ? true : undefined}
          onPointerDownCapture={
            isBackgroundInert || isPosterPreviewOpen ? undefined : onShellPointerDownCloseScopedOverlays
          }
        >
        {/* Spacer for Window Controls (Axis A) */}
        <div className="h-[42px] flex-shrink-0 w-full" />
        
        {/* Sidebar Header / Search (Axis B) */}
        <div className="h-12 flex items-center pl-[9px] pr-4 min-w-[223px] flex-shrink-0">
          <div
            ref={previewSearchRootRef}
            className={`relative group w-full ${isSidebarSearchInactive ? 'pointer-events-none' : ''}`}
          >
            {/* 16×16 素材缩放到 14×14，与原先 lucide Search size={14} 一致。 */}
            <img draggable={false}
              src="/icons/search.svg"
              alt=""
              width={14}
              height={14}
              className={`pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${
                isSidebarSearchInactive ? 'opacity-15' : 'opacity-40'
              }`}
              aria-hidden
            />
            <input 
              ref={searchInputRef}
              type="text" 
              placeholder="Search FilmBase"
              value={sidebarSearchValue}
              disabled={isPreviewSearchDisabled}
              onChange={(e) => {
                const next = e.target.value;
                if (isPosterPreviewOpen) {
                  setPreviewSearchQuery(next);
                  setPreviewSearchDropdownOpen(next.length > 0);
                  return;
                }
                setSearchQuery(next);
              }}
              onKeyDown={(e) => {
                if (!isPosterPreviewOpen || isPreviewSearchDisabled) return;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  if (!showPreviewSearchDropdown) return;
                  e.preventDefault();
                  setPreviewSearchHighlight((current) => {
                    const next = nextPreviewSearchHighlightIndex(
                      current,
                      e.key === 'ArrowDown' ? 1 : -1,
                      previewSearchResults.length,
                    );
                    return next < 0 ? 0 : next;
                  });
                  return;
                }
                if (e.key === 'Enter') {
                  if (!showPreviewSearchDropdown) return;
                  e.preventDefault();
                  const picked = previewSearchResults[previewSearchHighlight] ?? previewSearchResults[0];
                  if (picked) jumpPreviewSearchToMovie(picked);
                  return;
                }
                if (e.key === 'Escape' && previewSearchDropdownOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  setPreviewSearchDropdownOpen(false);
                }
              }}
              className={`w-full h-[36px] bg-black/30 border-2 border-transparent rounded-[18px] py-0 pl-8 pr-8 text-[13px] font-normal transition-all text-white shadow-inner focus:border-[#E99896] focus:ring-0 focus:outline-none ${

                isSidebarSearchInactive ? 'placeholder:text-white/10' : 'placeholder:text-white/20'

              }`}
            />
            {sidebarSearchValue && (
              <ClearSearchButton
                iconSize={14}
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 flex h-3.5 w-3.5 items-center justify-center rounded-full ${
                  isSidebarSearchInactive ? 'opacity-[0.2]' : ''
                }`}
                onClear={() => {
                  if (isPosterPreviewOpen) {
                    setPreviewSearchQuery('');
                    setPreviewSearchDropdownOpen(false);
                    setPreviewSearchHighlight(0);
                  } else {
                    setSearchQuery('');
                  }
                  searchInputRef.current?.focus();
                }}
              />
            )}
            {showPreviewSearchDropdown ? (
              <div
                role="listbox"
                aria-label="Film search results"
                className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-[min(320px,calc(100vh-160px))] overflow-y-auto rounded-lg border border-white/10 bg-[#1F1F1F] py-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
              >
                {previewSearchResults.length === 0 ? (
                  <p className="px-3 py-2 text-[12px] text-white/40">No films found</p>
                ) : (
                  previewSearchResults.map((movie, index) => (
                    <button
                      key={movie.id}
                      type="button"
                      role="option"
                      aria-selected={index === previewSearchHighlight}
                      onMouseEnter={() => setPreviewSearchHighlight(index)}
                      onClick={() => jumpPreviewSearchToMovie(movie)}
                      className={`flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left ${
                        index === previewSearchHighlight ? 'bg-white/10' : 'hover:bg-white/5'
                      }`}
                    >
                      <span className="min-w-0 truncate text-[12px] text-white">{movie.title}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-white/40">{movie.year}</span>
                    </button>
                  ))
                )}
              </div>
            ) : null}
          </div>
        </div>
        <div
          className={`flex h-6 min-w-[223px] flex-shrink-0 items-center justify-between px-6 text-[11px] font-medium text-white/40 ${
            isPreviewLibraryChromeDimmed ? 'pointer-events-none opacity-[0.2]' : ''
          }`}
        >
          {activeFilterCount > 0 ? (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto text-white/40 transition-colors hover:text-white/80"
            >
              Clear
            </button>
          ) : null}
        </div>
        <div
          ref={sidebarScrollRef}
          className={`filmbase-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden pl-1 pr-4 pb-2 min-w-[223px] [scrollbar-gutter:stable] ${
            isPosterPreviewOpen ? 'filmbase-sidebar-scrollbar-preview-hidden' : ''
          }`}
        >
          <div
            aria-hidden
            className="pointer-events-none sticky top-0 z-20 -mb-6 h-6 w-[203px] bg-[var(--film-sidebar-bg)]"
          />
          <nav className="space-y-2">
            <div
              className={`space-y-2 ease-out ${
                isMoviesHydrated ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
            <div ref={setGenreFlipNode} data-sidebar-flip="genre" className="relative bg-[var(--film-sidebar-bg)]">
              <motion.button
                type="button"
                initial={false}
                animate={{ opacity: sidebarFilterHeaderOpacity }}
                transition={{
                  duration: prefersSidebarFilterReducedMotion
                    ? 0
                    : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                  ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
                  delay: getStaggerDelaySec(0),
                }}
                onClick={() => {
                  if (isPreviewSidebarCollapsed) return;
                  toggleSection('genre');
                }}
                disabled={!isMoviesHydrated}
                tabIndex={isMoviesHydrated ? 0 : -1}
                aria-disabled={!isMoviesHydrated || isPreviewSidebarCollapsed}
                className={`sticky top-0 z-30 flex h-6 w-[198px] items-center justify-between pl-2.5 pr-2 text-[12px] font-bold text-white/40 uppercase tracking-wider mb-1.5 group bg-[var(--film-sidebar-bg)] transition-colors disabled:cursor-default ${
                  isPreviewSidebarCollapsed ? 'cursor-default' : 'hover:text-white/60'
                }`}
              >
                {!isSectionLabelReady('genre') ? (
                  <SidebarSectionLabelShimmer label="Genre" />
                ) : (
                  <span>Genre</span>
                )}
                {isPreviewSidebarCollapsed ? null : (
                <motion.div
                  className={`shrink-0 ${isBackgroundInert ? 'opacity-[0.375]' : ''}`}
                  initial={{ rotate: 0 }}
                  animate={{ rotate: isSidebarDynamicFilterExpanded('genre') ? 90 : 0 }}
                  transition={{
                    duration: SIDEBAR_FILTER_CHEVRON_ROTATE_MS / 1000,
                    ease: [0.33, 1, 0.25, 1],
                  }}
                >
                  <ChevronRight size={16} strokeWidth={2.5} />
                </motion.div>
                )}
              </motion.button>
              <motion.div
                initial={false}
                animate={{ 
                  height: isPreviewSidebarCollapsed || isSidebarDynamicFilterExpanded('genre') ? 'auto' : 0,
                  opacity: isPreviewSidebarCollapsed || isSidebarDynamicFilterExpanded('genre') ? 1 : 0,
                }}
                transition={{
                  duration: prefersSidebarFilterReducedMotion
                    ? 0
                    : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                  ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
                  delay: getListStaggerDelaySec(0),
                }}
                className="overflow-hidden w-[203px]"
              >
                {isPreviewSidebarCollapsed ? (
                <ul data-sidebar-flip-list className="space-y-0.5 w-[203px]">
                  {previewGenreDisplay.map((row, index) =>
                    renderGenreSidebarRow(row.name, index, {
                      label: row.name,
                      trailingLabel: row.percent == null ? undefined : `${row.percent}%`,
                      locked: true,
                      hoverNote: row.estimated ? 'AI estimated' : undefined,
                    }),
                  )}
                </ul>
                ) : (
                <ul
                  id="genre-filter-list"
                  ref={genreListRef}
                  data-sidebar-flip-list
                  className="space-y-0.5 w-[203px]"
                  onPointerMove={onGenreListPointerMove}
                  onPointerUp={onGenreListPointerUp}
                  onPointerCancel={onGenreListPointerCancel}
                >
                  <AnimatePresence initial={false}>
                  {primaryGenres.map(renderGenreSidebarRow)}
                  {areGenreExtraRowsMounted ? (
                    <motion.li
                      key="genre-extra"
                      className={`genre-extra-rows overflow-hidden ${
                        isGenreListExpanded ? 'is-expanded' : ''
                      } ${areGenreExtraRowsCollapsing ? 'is-collapsing' : ''}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={sidebarRowCollapseTransition}
                      style={
                        {
                          '--genre-extra-rows-height': `${extraGenres.length * GENRE_ITEM_PITCH}px`,
                        } as React.CSSProperties
                      }
                      onTransitionEnd={(event) => {
                        if (
                          areGenreExtraRowsCollapsing &&
                          event.target === event.currentTarget &&
                          event.propertyName === 'max-height'
                        ) {
                          finishGenreExtraRowsCollapse();
                        }
                      }}
                    >
                      <ul className="space-y-0.5">
                        {extraGenres.map((genre, index) => renderGenreSidebarRow(genre, index + 7))}
                      </ul>
                    </motion.li>
                  ) : null}
                  <motion.li
                    key="genre-show-more"
                    className={`w-[198px] overflow-hidden ${isBackgroundInert ? 'opacity-[0.2]' : ''}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={sidebarRowCollapseTransition}
                  >
                    {areGenreExtraRowsMounted ? (
                      <button
                        type="button"
                        className="genre-show-fewer"
                        aria-expanded={isGenreListExpanded}
                        aria-controls="genre-filter-list"
                        onClick={collapseGenreExtraRows}
                      >
                        <span className="genre-show-toggle-icon" aria-hidden>
                          <img
                            draggable={false}
                            src="/icons/genre-show-less.svg"
                            alt=""
                            width={10}
                            height={10}
                          />
                        </span>
                        <span>Show less</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="genre-show-more"
                        aria-expanded="false"
                        aria-controls="genre-filter-list"
                        onClick={expandGenreExtraRows}
                      >
                        <span className="genre-show-toggle-icon" aria-hidden>
                          <img
                            draggable={false}
                            src="/icons/genre-show-more.svg"
                            alt=""
                            width={10}
                            height={10}
                          />
                        </span>
                        <span>{`Show ${extraGenres.length} more`}</span>
                      </button>
                    )}
                  </motion.li>
                  </AnimatePresence>
                </ul>
                )}
              </motion.div>
            </div>

            <div ref={setYearFlipNode} data-sidebar-flip="year" className="relative z-[1] bg-[var(--film-sidebar-bg)]">
              <motion.button
                type="button"
                initial={false}
                animate={{ opacity: sidebarFilterHeaderOpacity }}
                transition={{
                  duration: prefersSidebarFilterReducedMotion
                    ? 0
                    : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                  ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
                  delay: getStaggerDelaySec(1),
                }}
                onClick={() => {
                  if (isPreviewSidebarCollapsed) return;
                  toggleSection('year');
                }}
                disabled={!isMoviesHydrated}
                tabIndex={isMoviesHydrated ? 0 : -1}
                aria-disabled={!isMoviesHydrated || isPreviewSidebarCollapsed}
                className={`sticky top-0 z-10 flex h-6 w-[198px] items-center justify-between pl-2.5 pr-2 text-[12px] font-bold text-white/40 uppercase tracking-wider mb-1.5 group bg-[var(--film-sidebar-bg)] transition-colors disabled:cursor-default ${
                  isPreviewSidebarCollapsed ? 'cursor-default' : 'hover:text-white/60'
                }`}
              >
                {!isSectionLabelReady('year') ? (
                  <SidebarSectionLabelShimmer label="Year" />
                ) : (
                  <span>Year</span>
                )}
                {isPreviewSidebarCollapsed ? null : (
                <motion.div
                  className={`shrink-0 ${isBackgroundInert ? 'opacity-[0.375]' : ''}`}
                  initial={{ rotate: 0 }}
                  animate={{ rotate: isSidebarDynamicFilterExpanded('year') ? 90 : 0 }}
                  transition={{
                    duration: SIDEBAR_FILTER_CHEVRON_ROTATE_MS / 1000,
                    ease: [0.33, 1, 0.25, 1],
                  }}
                >
                  <ChevronRight size={16} strokeWidth={2.5} />
                </motion.div>
                )}
              </motion.button>
              <motion.div
                initial={false}
                animate={{ 
                  height: isPreviewSidebarCollapsed || isSidebarDynamicFilterExpanded('year') ? 'auto' : 0,
                  opacity: isPreviewSidebarCollapsed || isSidebarDynamicFilterExpanded('year') ? 1 : 0,
                }}
                transition={{
                  duration: prefersSidebarFilterReducedMotion
                    ? 0
                    : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                  ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
                  delay: getListStaggerDelaySec(1),
                }}
                className="overflow-hidden w-[203px]"
              >
                <ul data-sidebar-flip-list className="space-y-0.5 w-[203px]">
                  {isPreviewSidebarCollapsed && previewSidebarMovie ? (
                    <li key={`preview-year-${previewSidebarMovie.year}`} className="w-[203px] overflow-hidden">
                      <PreviewSidebarYearRow
                        year={previewSidebarMovie.year}
                        dimmed={isBackgroundInert}
                      />
                    </li>
                  ) : (
                  years.map((year, index) => {
                    const active = selectedYears.includes(year);
                    const nextActive = index < years.length - 1 && selectedYears.includes(years[index + 1]);
                    const highlighted = active || hoveredYearIndex === index;
                    const nextHighlighted = nextActive || hoveredYearIndex === index + 1;
                    const connectorState =
                      highlighted && nextHighlighted
                        ? 'hidden'
                        : highlighted
                          ? 'short-after'
                          : nextHighlighted
                            ? 'short-before'
                            : 'normal';
                    return (
                    <li key={year} className="w-[203px]">
                      <SidebarYearTimelineFilterRow
                        label={year}
                        count={yearMovieCounts.get(year) ?? 0}
                        active={active}
                        hovered={hoveredYearIndex === index}
                        isInert={isBackgroundInert}
                        connectorState={index < years.length - 1 ? connectorState : null}
                        onClick={() => toggleFilter(selectedYears, year, setSelectedYears)}
                        onMouseEnter={() => setHoveredYearIndex(index)}
                        onMouseLeave={() => setHoveredYearIndex(null)}
                      />
                    </li>
                    );
                  })
                  )}
                </ul>
              </motion.div>
            </div>

            <div ref={setRatingsFlipNode} data-sidebar-flip="ratings" className="relative z-[2] bg-[var(--film-sidebar-bg)]">
              <motion.button
                type="button"
                initial={false}
                animate={{ opacity: sidebarFilterHeaderOpacity }}
                transition={{
                  duration: prefersSidebarFilterReducedMotion
                    ? 0
                    : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                  ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
                  delay: getStaggerDelaySec(2),
                }}
                onClick={() => {
                  if (isPreviewSidebarCollapsed) return;
                  toggleSection('ratings');
                }}
                disabled={!isMoviesHydrated}
                tabIndex={isMoviesHydrated ? 0 : -1}
                aria-disabled={!isMoviesHydrated || isPreviewSidebarCollapsed}
                className={`sticky top-0 z-10 flex h-6 w-[198px] items-center justify-between pl-2.5 pr-2 text-[12px] font-bold text-white/40 uppercase tracking-wider mb-1.5 group bg-[var(--film-sidebar-bg)] transition-colors disabled:cursor-default ${
                  isPreviewSidebarCollapsed ? 'cursor-default' : 'hover:text-white/60'
                }`}
              >
                {!isSectionLabelReady('ratings') ? (
                  <SidebarSectionLabelShimmer label="My Rating" />
                ) : (
                  <span>My Rating</span>
                )}
                {isPreviewSidebarCollapsed ? null : (
                <motion.div
                  className={`shrink-0 ${isBackgroundInert ? 'opacity-[0.375]' : ''}`}
                  initial={{ rotate: 0 }}
                  animate={{ rotate: isSidebarDynamicFilterExpanded('ratings') ? 90 : 0 }}
                  transition={{
                    duration: SIDEBAR_FILTER_CHEVRON_ROTATE_MS / 1000,
                    ease: [0.33, 1, 0.25, 1],
                  }}
                >
                  <ChevronRight size={16} strokeWidth={2.5} />
                </motion.div>
                )}
              </motion.button>
              <motion.div
                initial={false}
                animate={{ 
                  height: isPreviewSidebarCollapsed || isSidebarDynamicFilterExpanded('ratings') ? 'auto' : 0,
                  opacity: isPreviewSidebarCollapsed || isSidebarDynamicFilterExpanded('ratings') ? 1 : 0,
                }}
                transition={{
                  duration: prefersSidebarFilterReducedMotion
                    ? 0
                    : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                  ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
                  delay: getListStaggerDelaySec(2),
                }}
                className="overflow-hidden w-[203px]"
              >
                <ul data-sidebar-flip-list className="space-y-0.5 w-[203px]">
                  {isPreviewSidebarCollapsed && previewSidebarMovie ? (
                    <>
                    <li key="preview-rating" className="w-[203px] overflow-hidden">
                      <PreviewSidebarStarRating
                        value={previewSidebarMovie.personalRating || 0}
                        disabled={isBackgroundInert}
                        onChange={(nextRating) => handleRatingChange(previewSidebarMovie.id, nextRating)}
                      />
                    </li>
                    <li key="preview-external-ratings" className="w-[203px] overflow-hidden">
                      <PreviewSidebarExternalRatingsRow
                        imdbRating={previewSidebarMovie.imdbRating}
                        rottenTomatoes={previewSidebarMovie.rottenTomatoes}
                        dimmed={isBackgroundInert}
                      />
                    </li>
                    </>
                  ) : (
                  ratings.map((rating) => (
                    <li key={rating} className="w-[203px] overflow-hidden">
                      <SidebarMyRatingFilterRow
                        rating={rating}
                        count={ratingMovieCounts.get(rating) ?? 0}
                        active={selectedRatings.includes(rating)}
                        isInert={isBackgroundInert}
                        onClick={() => toggleFilter(selectedRatings, rating, setSelectedRatings)}
                      />
                    </li>
                  ))
                  )}
                </ul>
              </motion.div>
            </div>
            </div>
          </nav>
        </div>

        {isSidebarOpen && previewVhsSleeve ? (
          isVhs3dOpen && posterPreviewMovie ? (
            <VhsSidebarPosterReturn
              title={posterPreviewMovie.title}
              posterUrl={
                getPosterPreviewDisplayedSrc(
                  posterPreviewMovie,
                  pendingPosterUrl,
                  isScopedPosterUploadOpen,
                  posterSignFailedIds.has(posterPreviewMovie.id),
                ) || previewPosterLiveSrc
              }
              onReturn={() => setIsVhs3dOpen(false)}
            />
          ) : (
            <VhsErrorBoundary resetKey={previewVhsSleeve.spreadUrl}>
              <VhsSidebarEntry
                sleeve={previewVhsSleeve}
                hidden={false}
                onOpen={() => setIsVhs3dOpen(true)}
              />
            </VhsErrorBoundary>
          )
        ) : null}

        <div className="mt-auto w-full min-w-[223px] flex-shrink-0 overflow-hidden">
          <AnimatePresence initial={false}>
          {!isPreviewSidebarCollapsed ? (
          <motion.div
            key="sidebar-library-bottom-chrome"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              duration: prefersSidebarFilterReducedMotion
                ? 0
                : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
              ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
            }}
            className="overflow-hidden"
          >
	        <div className="border-t border-white/5 pb-2 pl-1 pr-4 pt-4">
          <button
            type="button"
            onClick={resetFilters}
            className={`group/allfilms flex h-9 w-full items-center rounded-lg text-[12px] font-bold tracking-wider transition-colors ${
              isPreviewLibraryChromeDimmed
                ? 'pointer-events-none cursor-default text-white/15'
                : isAllFilmsDefaultView
                  ? 'text-white'
                  : 'text-white/60 hover:bg-white/5'
            }`}
          >
            <span
              className="grid h-full w-[198px] min-w-0 items-center"
              style={{
                gridTemplateColumns: 'minmax(0, 1fr) 16px var(--filmbase-scrollbar-gutter, 8px)',
              }}
            >
              <span className="col-start-1 flex min-w-0 items-center gap-3 pl-3">
                <span className="block h-[20px] w-[20px] shrink-0">
                  <img draggable={false}
                    src="/icons/films.svg"
                    alt=""
                    width={20}
                    height={20}
                    className={`pointer-events-none h-[20px] w-[20px] transition-opacity ${
                      isPreviewLibraryChromeDimmed
                        ? 'opacity-[0.15]'
                        : isAllFilmsDefaultView
                          ? 'opacity-100'
                          : 'opacity-40 group-hover/allfilms:opacity-100'
                    }`}
                    decoding="async"
                    aria-hidden
                  />
                </span>
                <span className="min-w-0 flex-1 text-left">All Films</span>
              </span>
              {shouldShowSidebarAllFilmsCount ? (
                <span className="col-start-2 flex h-full items-center justify-center text-center leading-none">
                  {!isMoviesHydrated ? (
                    sidebarAllFilmsLoadingCount.display == null ? (
                      <FlipboardCounter value={null} />
                    ) : (
                      <span className="tabular-nums leading-none" data-testid="flipboard-counter">
                        {sidebarAllFilmsLoadingCount.display}
                      </span>
                    )
                  ) : (
                    sidebarAllFilmsSettledCount
                  )}
                </span>
              ) : null}
            </span>
          </button>
          <button
            type="button"
            disabled={isRecentlyAddedDisabled}
            onClick={() => {
              if (isRecentlyAddedDisabled) return;
              setSelectedGenres([]);
              setSelectedYears([]);
              setSelectedRatings([]);
              setSearchQuery('');
              setIsRecentlyAddedFilter(true);
            }}
            className={`group/recent flex h-9 w-full items-center rounded-lg text-[12px] font-bold tracking-wider transition-colors ${
              isRecentlyAddedDisabled
                ? 'cursor-default text-white/15'
                : isRecentlyAddedFilter
                ? 'text-white'
                : 'text-white/60 hover:bg-white/5'
            } ${isPreviewLibraryChromeDimmed && !isRecentlyAddedDisabled ? 'pointer-events-none opacity-[0.2]' : ''}`}
          >
            <span
              className="grid h-full w-[198px] min-w-0 items-center"
              style={{
                gridTemplateColumns: 'minmax(0, 1fr) 16px var(--filmbase-scrollbar-gutter, 8px)',
              }}
            >
              <span className="col-start-1 flex min-w-0 items-center gap-3 pl-3">
                <span className="block h-[20px] w-[20px] shrink-0">
                  <img draggable={false}
                    src="/icons/recently-added.svg"
                    alt=""
                    width={20}
                    height={20}
                    className={`pointer-events-none h-[20px] w-[20px] transition-opacity ${
                      isRecentlyAddedDisabled
                        ? 'opacity-[0.15]'
                        : isRecentlyAddedFilter
                          ? 'opacity-100'
                          : 'opacity-40 group-hover/recent:opacity-100'
                    }`}
                    decoding="async"
                    aria-hidden
                  />
                </span>
                <span className="min-w-0 flex-1 text-left">Recently Added</span>
              </span>
              {isRecentlyAddedFilter ? (
                <span className="col-start-2 flex h-full items-center justify-center text-center leading-none">
                  {recentlyAddedCount}
                </span>
              ) : null}
            </span>
          </button>
        </div>
          </motion.div>
          ) : null}
          </AnimatePresence>
          <AnimatePresence initial={false}>
          {previewSidebarMovie ? (
          <motion.div
            key="sidebar-preview-trailer"
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            transition={{
              duration: prefersSidebarFilterReducedMotion
                ? 0
                : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
              ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
            }}
            className="overflow-hidden"
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{
                duration: prefersSidebarFilterReducedMotion
                  ? 0
                  : SIDEBAR_FILTER_SECTION_REVEAL_MS / 1000,
                ease: SIDEBAR_FILTER_SECTION_REVEAL_EASE,
              }}
            >
            <PreviewSidebarTrailerBlock
              title={previewSidebarMovie.title}
              cast={previewSidebarMovie.cast ?? []}
              playing={isPreviewTrailerPlaying || isVhs3dOpen}
              dimmed={isBackgroundInert}
              disabled={
                !isPreviewSidebarCollapsed ||
                isPreviewTrailerPlaying ||
                isPosterPreviewEnterAnimating ||
                isPosterPreviewSubModeActive ||
                isAwaitingPosterApplyConfirm ||
                isBackgroundInert
              }
              onPlay={() => {
                setIsPreviewTrailerPlaying(true);
              }}
            />
            </motion.div>
          </motion.div>
          ) : null}
          </AnimatePresence>
        </div>

      </aside>

      {/* Main Content：顶栏与主列表分区滚动，海报预览 overlay 仅盖住列表区 */}
      <main className="relative flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden h-full">
        {/* Unified Header & Toolbar */}
        <div
          className={`relative z-[60] flex-shrink-0 bg-[#121212]/70 backdrop-blur-xl ${
            isBackgroundInert && !isPosterPreviewOpen ? 'pointer-events-none cursor-default' : ''
          }`}
          inert={isBackgroundInert && !isPosterPreviewOpen ? true : undefined}
          onPointerDownCapture={
            isBackgroundInert || isPosterPreviewOpen ? undefined : onShellPointerDownCloseScopedOverlays
          }
        >
          {/**
           * 标题行固定 `h-10`：预览与普通模式总高度一致，避免工具栏整体下移 8px；
           * 两种 `h1` 用同一套 class 并 `m-0` 抵消浏览器默认 heading margin，
           * 让 FilmBase 与预览片名垂直 / 排版完全一致，无 Y 轴偏移。
            */}
          <header className="relative flex h-[42px] shrink-0 items-center justify-center overflow-visible px-8 text-center">
            {isPosterPreviewOpen && posterPreviewMovie ? (
              <h1 className="filmbase-preview-title m-0 max-w-full truncate">
                {isVhs3dOpen && previewVhsSleeve
                  ? vhsPreviewHeaderLabel(
                      posterPreviewMovie.title,
                      posterPreviewMovie.year,
                      previewVhsSleeve.region,
                    )
                  : posterPreviewMovie.title}
              </h1>
            ) : !(isAddModalOpen || isDestructiveConfirmationOpen || isEditTrailerModalOpen || isTrailerOverlayInMain) ? (
              <h1
                className={`filmbase-wordmark m-0 ${isMoviesHydrated ? 'filmbase-wordmark--loaded' : 'filmbase-wordmark--loading'}`}
              >
                FILMBASE
              </h1>
            ) : null}
          </header>

          {/* Toolbar：海报预览打开时切换为预览模式控件；左右槽固定宽度使 slider 水平位置不变 */}
          <div
            ref={previewToolbarRef}
            className="relative flex h-12 shrink-0 items-center justify-between px-8 [box-shadow:0px_2px_0px_0px_rgba(23,23,23,1)]"
          >
          {!isPosterPreviewOpen && activeFilterCount > 0 ? (
            <p className="pointer-events-none absolute left-1/2 top-1/2 z-0 m-0 max-w-[min(90%,36rem)] -translate-x-1/2 -translate-y-1/2 truncate text-center text-[13px] font-medium leading-5 text-white tabular-nums">
              {`${filteredMovies.length} ${filteredMovies.length === 1 ? 'film' : 'films'} found / ${activeFilterCount} ${activeFilterCount === 1 ? 'filter' : 'filters'}`}
            </p>
          ) : null}
          <div ref={previewToolbarLeftRef} className="relative z-10 flex shrink-0 items-center gap-8">
            {isPosterPreviewOpen ? (
              <>
                <div className="flex h-9 min-w-[5.5rem] shrink-0 items-center justify-start gap-2">
                  <button
                    type="button"
                    disabled={isPosterPreviewChromeLocked || isPreviewTrailerPlaying}
                    onClick={() => {
                      if (isVhs3dOpen) {
                        setIsVhs3dOpen(false);
                        return;
                      }
                      closePreviewWithShrink();
                    }}
                    className="group/backprev relative p-1.5 rounded-md text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-white/80"
                    title={
                      isPosterPreviewChromeLocked
                        ? isAwaitingPosterApplyConfirm
                          ? 'Use Apply or Cancel below'
                          : isFilmDnaOpen
                            ? 'Press ESC to exit Film DNA'
                            : 'Press ESC to exit info'
                        : 'Back'
                    }
                    aria-label="Close poster preview"
                  >
                    <span className="block h-[18px] w-[18px] shrink-0">
                      <img draggable={false}
                        src="/icons/back.svg"
                        alt=""
                        width={18}
                        height={18}
                        className={`pointer-events-none h-[18px] w-[18px] transition-opacity ${
                          isPosterPreviewChromeLocked || isPreviewTrailerPlaying
                            ? 'opacity-15'
                            : 'opacity-40 group-hover/backprev:opacity-100'
                        }`}
                        decoding="async"
                        aria-hidden
                      />
                    </span>
                  </button>
                  {!isVhs3dOpen ? (
                    <>
                  <button
                    type="button"
                    disabled={
                      isPosterPreviewEnterAnimating ||
                      isAwaitingPosterApplyConfirm ||
                      !posterPreviewMovie.title?.trim() ||
                      (isFilmDnaOpen && filmDnaStatus === 'loading') ||
                      isFilmDnaExiting ||
                      isPreviewTrailerPlaying
                    }
                    onPointerDownCapture={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!posterPreviewMovie.title?.trim()) return;
                      if (isFilmDnaOpen && filmDnaStatus === 'loading') return;
                      if (isFilmDnaExiting) return;
                      toggleFilmDnaMode(posterPreviewMovie);
                    }}
                    title={isFilmDnaOpen ? 'Exit Film DNA mode' : 'Film DNA'}
                    aria-label={isFilmDnaOpen ? 'Exit Film DNA mode' : 'Film DNA'}
                    aria-pressed={isFilmDnaOpen}
                    className={`group/filmdna relative rounded-md p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                      isPosterPreviewEnterAnimating ||
                      isAwaitingPosterApplyConfirm ||
                      !posterPreviewMovie.title?.trim() ||
                      (isFilmDnaOpen && filmDnaStatus === 'loading') ||
                      isFilmDnaExiting ||
                      isPreviewTrailerPlaying ||
                      isVhs3dOpen
                        ? 'text-white/25'
                        : isFilmDnaOpen
                          ? 'bg-[#EA9794] text-black hover:bg-[#E08A87]'
                          : 'text-white/40 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <span className="relative block h-[20px] w-[20px] shrink-0">
                      {isPosterPreviewEnterAnimating ||
                      isAwaitingPosterApplyConfirm ||
                      !posterPreviewMovie.title?.trim() ||
                      (isFilmDnaOpen && filmDnaStatus === 'loading') ||
                      isFilmDnaExiting ||
                      isPreviewTrailerPlaying ||
                      isVhs3dOpen ? (
                        <img
                          draggable={false}
                          src="/icons/film-dna.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] shrink-0 opacity-15"
                          decoding="async"
                          aria-hidden
                        />
                      ) : isFilmDnaOpen ? (
                        <img
                          draggable={false}
                          src="/icons/film-dna-active.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] opacity-75 transition-opacity group-hover/filmdna:opacity-100"
                          decoding="async"
                          aria-hidden
                        />
                      ) : (
                        <img
                          draggable={false}
                          src="/icons/film-dna.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] opacity-40 transition-opacity group-hover/filmdna:opacity-100"
                          decoding="async"
                          aria-hidden
                        />
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      isPosterPreviewEnterAnimating ||
                      isAwaitingPosterApplyConfirm ||
                      isFilmDnaOpen ||
                      isPreviewTrailerPlaying ||
                      isVhs3dOpen
                    }
                    onPointerDownCapture={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isFilmDnaOpen) exitFilmDnaMode();
                      setIsInfoMode((v) => !v);
                    }}
                    title={isInfoMode ? 'Exit info mode' : 'Film info'}
                    aria-label={isInfoMode ? 'Exit info mode' : 'Film info'}
                    aria-pressed={isInfoMode}
                    className={`group/infoprev relative p-1.5 rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                      isPosterPreviewEnterAnimating ||
                      isAwaitingPosterApplyConfirm ||
                      isFilmDnaOpen ||
                      isPreviewTrailerPlaying ||
                      isVhs3dOpen
                        ? 'text-white/25'
                        : isInfoMode
                          ? 'bg-[#EA9794] text-black hover:bg-[#E08A87]'
                          : 'text-white/40 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <span className="relative block h-[20px] w-[20px] shrink-0">
                      {isPosterPreviewEnterAnimating || isAwaitingPosterApplyConfirm || isFilmDnaOpen || isPreviewTrailerPlaying || isVhs3dOpen ? (
                        <img draggable={false}
                          src="/icons/info.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] shrink-0 opacity-15"
                          decoding="async"
                          aria-hidden
                        />
                      ) : isInfoMode ? (
                        <img draggable={false}
                          src="/icons/info-active.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] opacity-75 transition-opacity group-hover/infoprev:opacity-100"
                          decoding="async"
                          aria-hidden
                        />
                      ) : (
                        <img draggable={false}
                          src="/icons/info.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] opacity-40 transition-opacity group-hover/infoprev:opacity-100"
                          decoding="async"
                          aria-hidden
                        />
                      )}
                    </span>
                  </button>
                    </>
                  ) : null}
                </div>
                {!isVhs3dOpen ? (
                <div className="-ml-[22px] flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewSliderPercent((p) =>
                        Math.max(
                          previewSliderMinPercent,
                          Math.min(previewSliderMaxPercent, p - 5),
                        ),
                      );
                      setPreviewPan({ x: 0, y: 0 });
                    }}
                    disabled={
                      previewSliderPercent <= previewSliderMinPercent ||
                      isPosterPreviewZoomControlsDisabled
                    }
                    className="group/prevfit relative flex h-8 w-8 shrink-0 items-center justify-center text-white/40 hover:text-white disabled:cursor-not-allowed disabled:text-white/10 transition-colors"
                    title="Toward fit / fill"
                  >
                    <img draggable={false}
                      src="/icons/poster-preview-fit.svg"
                      alt=""
                      width={20}
                      height={20}
                      className={`pointer-events-none h-[20px] w-[20px] shrink-0 transition-opacity ${
                        previewSliderPercent <= previewSliderMinPercent ||
                        isPosterPreviewZoomControlsDisabled
                          ? 'opacity-15'
                          : 'opacity-40 group-hover/prevfit:opacity-100'
                      }`}
                      decoding="async"
                      aria-hidden
                    />
                  </button>
                  <div className="group relative flex h-8 w-32 shrink-0 items-center">
                    {previewSliderHoverLabel && !isPosterPreviewSubModeActive ? (
                      <span
                        className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-md border border-white/10 bg-zinc-900/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100"
                        style={{
                          left: `${previewZoomSliderNorm * 100}%`,
                          transform: 'translateX(-50%)',
                        }}
                      >
                        {previewSliderHoverLabel}
                      </span>
                    ) : null}
                    <div
                      className="relative h-8 w-full"
                      onPointerDownCapture={(e) => {
                        if (isPosterPreviewZoomControlsDisabled) return;
                        if (e.button !== 0) return;
                        setIsPreviewZoomSliderPressed(true);
                      }}
                    >
                      <div
                        className="pointer-events-none absolute left-0 top-1/2 w-full -translate-y-1/2 bg-white/15"
                        style={{
                          height: POSTER_SIZE_SLIDER_TRACK_H_PX,
                          borderRadius: POSTER_SIZE_SLIDER_TRACK_H_PX / 2,
                        }}
                        aria-hidden
                      />
                      <div
                        className={`pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 transition-colors ${
                          isPosterPreviewZoomControlsDisabled ? 'bg-white/15' : 'bg-white/40'
                        }`}
                        style={{
                          width: `calc(${POSTER_SIZE_SLIDER_TRACK_H_PX / 2}px + (100% - ${POSTER_SIZE_SLIDER_TRACK_H_PX}px) * ${previewZoomSliderNorm})`,
                          height: POSTER_SIZE_SLIDER_TRACK_H_PX,
                          borderRadius: POSTER_SIZE_SLIDER_TRACK_H_PX / 2,
                        }}
                        aria-hidden
                      />
                      <img draggable={false}
                        src={
                          isPosterPreviewZoomControlsDisabled
                            ? '/icons/poster-size-slider-thumb-disabled.svg'
                            : isPreviewZoomSliderPressed
                              ? '/icons/poster-size-slider-thumb-pressed.svg'
                              : '/icons/poster-size-slider-thumb.svg'
                        }
                        alt=""
                        width={POSTER_SIZE_SLIDER_THUMB_PX}
                        height={POSTER_SIZE_SLIDER_THUMB_PX}
                        className="pointer-events-none absolute top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 select-none"
                        style={{
                          left: `${previewZoomSliderNorm * 100}%`,
                        }}
                        decoding="async"
                        aria-hidden
                      />
                      <input
                        type="range"
                        min={previewSliderMinPercent}
                        max={100}
                        step="0.1"
                        value={previewSliderPercent}
                        disabled={isPosterPreviewZoomControlsDisabled}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          const snapped =
                            previewSliderMaxPercent - v <= PREVIEW_ZOOM_SLIDER_SNAP_TO_MAX
                              ? previewSliderMaxPercent
                              : v;
                          setPreviewSliderPercent(
                            Math.min(
                              previewSliderMaxPercent,
                              Math.max(previewSliderMinPercent, snapped),
                            ),
                          );
                          setPreviewPan({ x: 0, y: 0 });
                        }}
                        className="absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none opacity-0 focus:outline-none disabled:cursor-not-allowed"
                        aria-label="Poster preview: fit versus 100 percent scale"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewSliderPercent((p) =>
                        Math.min(
                          previewSliderMaxPercent,
                          Math.max(previewSliderMinPercent, p + 5),
                        ),
                      );
                      setPreviewPan({ x: 0, y: 0 });
                    }}
                    disabled={
                      previewSliderPercent >= previewSliderMaxPercent ||
                      isPosterPreviewZoomControlsDisabled
                    }
                    className="group/prev100 relative flex h-8 w-8 shrink-0 items-center justify-center text-white/40 hover:text-white disabled:cursor-not-allowed disabled:text-white/10 transition-colors"
                    title="Toward 100%"
                  >
                    <img draggable={false}
                      src="/icons/poster-preview-100.svg"
                      alt=""
                      width={20}
                      height={20}
                      className={`pointer-events-none h-[20px] w-[20px] shrink-0 transition-opacity ${
                        previewSliderPercent >= previewSliderMaxPercent ||
                        isPosterPreviewZoomControlsDisabled
                          ? 'opacity-15'
                          : 'opacity-40 group-hover/prev100:opacity-100'
                      }`}
                      decoding="async"
                      aria-hidden
                    />
                  </button>
                </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="flex h-9 min-w-[5.5rem] shrink-0 items-center justify-start gap-2">
                  <button
                    type="button"
                    onClick={() => handleLibraryViewModeChange('grid')}
                    title={libraryToolbarLockTooltip ?? 'Grid view'}
                    aria-label="Grid view"
                    aria-pressed={viewMode === 'grid'}
                    disabled={isLibraryToolbarLocked}
                    className={`group/viewgrid relative p-1.5 rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                      isLibraryToolbarLocked
                        ? 'text-white/25'
                        : viewMode === 'grid'
                          ? 'bg-white/10 text-white'
                          : 'text-white/40 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <span className="block h-5 w-5 shrink-0">
                      <img draggable={false}
                        src="/icons/view-grid.svg"
                        alt=""
                        width={20}
                        height={20}
                        className={`pointer-events-none h-5 w-5 transition-opacity ${
                          isLibraryToolbarLocked
                            ? 'opacity-15'
                            : viewMode === 'grid'
                              ? 'opacity-100'
                              : 'opacity-40 group-hover/viewgrid:opacity-100'
                        }`}
                        decoding="async"
                        aria-hidden
                      />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLibraryViewModeChange('list')}
                    title={libraryToolbarLockTooltip ?? 'List view'}
                    aria-label="List view"
                    aria-pressed={viewMode === 'list'}
                    disabled={isLibraryToolbarLocked}
                    className={`group/viewlist relative p-1.5 rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                      isLibraryToolbarLocked
                        ? 'text-white/25'
                        : viewMode === 'list'
                          ? 'bg-white/10 text-white'
                          : 'text-white/40 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <span className="block h-5 w-5 shrink-0">
                      <img draggable={false}
                        src="/icons/view-list.svg"
                        alt=""
                        width={20}
                        height={20}
                        className={`pointer-events-none h-5 w-5 transition-opacity ${
                          isLibraryToolbarLocked
                            ? 'opacity-15'
                            : viewMode === 'list'
                              ? 'opacity-100'
                              : 'opacity-40 group-hover/viewlist:opacity-100'
                        }`}
                        decoding="async"
                        aria-hidden
                      />
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      posterSizeUserAdjustedRef.current = true;
                      setPosterSize(posterSizeLevels[Math.max(0, posterSizeLevelIndex - 1)]!);
                    }}
                    disabled={
                      isPosterSizeControlDisabled ||
                      posterSizeLevelIndex === 0
                    }
                    className="group/postdec relative flex h-8 w-8 shrink-0 items-center justify-center text-white/40 hover:text-white disabled:cursor-not-allowed disabled:text-white/10 transition-colors"
                    title={mainLibraryToolbarLockReason ?? 'Decrease poster size'}
                  >
                    <img draggable={false}
                      src="/icons/poster-size-decrease.svg"
                      alt=""
                      width={20}
                      height={20}
                      className={`pointer-events-none h-[20px] w-[20px] shrink-0 transition-opacity ${
                        isPosterSizeControlDisabled || posterSizeLevelIndex === 0
                          ? 'opacity-15'
                          : 'opacity-40 group-hover/postdec:opacity-100'
                      }`}
                      decoding="async"
                      aria-hidden
                    />
                  </button>
                  <div
                    className="relative h-8 shrink-0"
                    style={{ width: posterSizeSliderTrackWidthPx }}
                    onPointerDownCapture={(e) => {
                      if (isPosterSizeControlDisabled) return;
                      if (e.button !== 0) return;
                      setIsPosterSizeSliderPressed(true);
                    }}
                  >
                    <div
                      className="pointer-events-none absolute left-0 top-1/2 flex w-full -translate-y-1/2"
                      style={{ gap: GRID_POSTER_SIZE_SLIDER_SEGMENT_GAP_PX }}
                      aria-hidden
                    >
                      {Array.from({ length: posterSizeSliderSegmentCount }, (_, segmentIndex) => (
                        <span
                          key={segmentIndex}
                          className={
                            isPosterSizeControlDisabled || segmentIndex >= posterSizeLevelIndex
                              ? 'bg-white/15 transition-colors'
                              : 'bg-white/40 transition-colors'
                          }
                          style={{
                            width: posterSizeSliderSegmentWidthPx,
                            height: POSTER_SIZE_SLIDER_TRACK_H_PX,
                            borderTopLeftRadius:
                              segmentIndex === 0 ? POSTER_SIZE_SLIDER_TRACK_H_PX / 2 : 0,
                            borderBottomLeftRadius:
                              segmentIndex === 0 ? POSTER_SIZE_SLIDER_TRACK_H_PX / 2 : 0,
                            borderTopRightRadius:
                              segmentIndex === posterSizeSliderSegmentCount - 1
                                ? POSTER_SIZE_SLIDER_TRACK_H_PX / 2
                                : 0,
                            borderBottomRightRadius:
                              segmentIndex === posterSizeSliderSegmentCount - 1
                                ? POSTER_SIZE_SLIDER_TRACK_H_PX / 2
                                : 0,
                          }}
                        />
                      ))}
                    </div>
                    <img draggable={false}
                      src={
                        isPosterSizeControlDisabled
                          ? '/icons/poster-size-slider-thumb-disabled.svg'
                          : isPosterSizeSliderPressed
                            ? '/icons/poster-size-slider-thumb-pressed.svg'
                            : '/icons/poster-size-slider-thumb.svg'
                      }
                      alt=""
                      width={POSTER_SIZE_SLIDER_THUMB_PX}
                      height={POSTER_SIZE_SLIDER_THUMB_PX}
                      className="pointer-events-none absolute top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 select-none"
                      style={{
                        left: `${(posterSizeLevelIndex / (posterSizeLevels.length - 1)) * 100}%`,
                      }}
                      decoding="async"
                      aria-hidden
                    />
                    <input
                      type="range"
                      min={0}
                      max={posterSizeLevels.length - 1}
                      step={1}
                      value={posterSizeLevelIndex}
                      disabled={isPosterSizeControlDisabled}
                      onChange={(e) => {
                        posterSizeUserAdjustedRef.current = true;
                        setPosterSize(posterSizeLevels[Number(e.target.value)]!);
                      }}
                      className="absolute inset-0 z-10 h-full w-full cursor-pointer appearance-none opacity-0 focus:outline-none disabled:cursor-not-allowed"
                      aria-label="Poster grid size"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      posterSizeUserAdjustedRef.current = true;
                      setPosterSize(
                        posterSizeLevels[Math.min(posterSizeLevels.length - 1, posterSizeLevelIndex + 1)]!,
                      );
                    }}
                    disabled={
                      isPosterSizeControlDisabled ||
                      posterSizeLevelIndex === posterSizeLevels.length - 1
                    }
                    className="group/postinc relative flex h-8 w-8 shrink-0 items-center justify-center text-white/40 hover:text-white disabled:cursor-not-allowed disabled:text-white/10 transition-colors"
                    title={mainLibraryToolbarLockReason ?? 'Increase poster size'}
                  >
                    <img draggable={false}
                      src="/icons/poster-size-increase.svg"
                      alt=""
                      width={20}
                      height={20}
                      className={`pointer-events-none h-5 w-5 shrink-0 transition-opacity ${
                        isPosterSizeControlDisabled || posterSizeLevelIndex === posterSizeLevels.length - 1
                          ? 'opacity-15'
                          : 'opacity-40 group-hover/postinc:opacity-100'
                      }`}
                      decoding="async"
                      aria-hidden
                    />
                  </button>
                </div>
              </>
            )}
          </div>

          <div ref={previewToolbarRightRef} className="relative z-10 flex min-w-[5.5rem] shrink-0 items-center justify-end gap-2">
              {isPosterPreviewOpen && posterPreviewMovie ? (
                isVhs3dOpen ? null : (() => {
                /**
                 * 仅当底部 action bar 真的可见时，按钮才作为「Close upload panel」toggle；
                 * 否则永远走「打开系统选图对话框」分支，避免 `isScopedPosterUploadOpen` 残留
                 * 状态导致用户需要点 2 次（取消系统对话框 / 取消选图后再尝试上传的场景）。
                 */
                const hasVisibleUploadPanel =
                  isScopedPosterUploadOpen &&
                  (Boolean(pendingPosterUrl) || Boolean(posterUploadError) || isPosterApplying);
                return (
                <>
                <button
                  type="button"
                  disabled={isPosterPreviewChromeLocked || isPreviewTrailerPlaying}
                  /**
                   * 父级 toolbar 在 capture 阶段挂了 `onShellPointerDownCloseScopedOverlays`，
                   * 会在 trailer / blur 抖动场景下重渲该按钮所在子树，导致首次 click 丢失。
                   * 在按钮 capture 阶段提前 stopPropagation，确保第一次点击就能触发 onClick。
                   */
                  onPointerDownCapture={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!posterPreviewMovie) return;
                    if (hasVisibleUploadPanel) {
                      closeScopedPosterUpload();
                    } else {
                      setPosterUploadError('');
                      setPendingPosterUrl(null);
                      setIsScopedPosterUploadOpen(true);
                      posterFileInputRef.current?.click();
                    }
                  }}
                  className="group/uploadprev relative flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-medium text-white/40 transition-colors hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:text-white/15 disabled:hover:bg-transparent disabled:hover:text-white/15"
                  title={
                    isAwaitingPosterApplyConfirm
                      ? 'Use Apply or Cancel below'
                      : isFilmDnaOpen
                        ? 'Press ESC to exit Film DNA'
                        : isInfoMode
                          ? 'Press ESC to exit info'
                          : hasVisibleUploadPanel
                            ? 'Close upload panel'
                            : 'Upload Poster'
                  }
                >
                  {/* 禁用态：`upload-poster-disabled.svg` 已含 fill-opacity；按钮不再叠加 disabled:opacity-* */}
                  <span className="relative block h-[20px] w-[20px] shrink-0">
                    {isPosterPreviewChromeLocked || isPreviewTrailerPlaying || isVhs3dOpen ? (
                      <img draggable={false}
                        src="/icons/upload-poster-disabled.svg"
                        alt=""
                        width={20}
                        height={20}
                        className="pointer-events-none block h-[20px] w-[20px]"
                        decoding="async"
                        aria-hidden
                      />
                    ) : (
                      <>
                        <img draggable={false}
                          src="/icons/upload-poster.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none absolute left-0 top-0 h-[20px] w-[20px] opacity-100 transition-opacity duration-150 ease-out group-hover/uploadprev:opacity-0"
                          decoding="async"
                          aria-hidden
                        />
                        <img draggable={false}
                          src="/icons/upload-poster-hover.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none absolute left-0 top-0 h-[20px] w-[20px] opacity-0 transition-opacity duration-150 ease-out group-hover/uploadprev:opacity-100"
                          decoding="async"
                          aria-hidden
                        />
                      </>
                    )}
                  </span>
                  Upload Poster
                </button>
                </>
                );
              })()
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setIsEditing(!isEditing)}
                    disabled={isLibraryToolbarLocked}
                    className={`group/editlib relative p-1.5 rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                      isLibraryToolbarLocked
                        ? 'text-white/25'
                        : isEditing
                          ? 'bg-[#EA9794] text-black hover:bg-[#E08A87]'
                          : 'text-white/40 hover:text-white hover:bg-white/5'
                    }`}
                    title={libraryToolbarLockTooltip ?? 'Edit Library'}
                  >
                    <span className="relative block h-[20px] w-[20px] shrink-0">
                      {isLibraryToolbarLocked ? (
                        <img draggable={false}
                          src="/icons/edit-library.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] shrink-0 opacity-15"
                          decoding="async"
                          aria-hidden
                        />
                      ) : (
                        <>
                          <img draggable={false}
                            src="/icons/edit-library.svg"
                            alt=""
                            width={20}
                            height={20}
                            className={`pointer-events-none absolute left-0 top-0 h-[20px] w-[20px] transition-opacity ${
                              isEditing ? 'opacity-0' : 'opacity-40 group-hover/editlib:opacity-100'
                            }`}
                            decoding="async"
                            aria-hidden
                          />
                          <img draggable={false}
                            src="/icons/edit-library-active.svg"
                            alt=""
                            width={20}
                            height={20}
                            className={`pointer-events-none absolute left-0 top-0 h-[20px] w-[20px] transition-opacity ${
                              isEditing ? 'opacity-75 group-hover/editlib:opacity-100' : 'opacity-0'
                            }`}
                            decoding="async"
                            aria-hidden
                          />
                        </>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(true)}
                    disabled={isAddMovieToolbarDisabled}
                    className="group/addmov relative p-1.5 rounded-md text-white/40 transition-colors enabled:hover:bg-white/5 enabled:hover:text-white disabled:cursor-not-allowed disabled:opacity-100"
                    title={
                      isLibraryToolbarLocked
                        ? (mainLibraryToolbarLockReason ?? 'Add Film')
                        : isEditing
                          ? 'Finish editing library first'
                          : 'Add Film'
                    }
                  >
                    <span className="relative block h-[20px] w-[20px] shrink-0">
                      {isAddMovieToolbarDisabled ? (
                        <img draggable={false}
                          src="/icons/add-movie.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] shrink-0 opacity-15"
                          decoding="async"
                          aria-hidden
                        />
                      ) : (
                        <img draggable={false}
                          src="/icons/add-movie.svg"
                          alt=""
                          width={20}
                          height={20}
                          className="pointer-events-none h-[20px] w-[20px] opacity-40 transition-opacity group-hover/addmov:opacity-100"
                          decoding="async"
                          aria-hidden
                        />
                      )}
                    </span>
                  </button>
                </>
              )}
          </div>

          {isPosterPreviewOpen &&
          !isVhs3dOpen &&
          previewNaturalSize &&
          previewNaturalSize.w > 0 &&
          previewNaturalSize.h > 0 &&
          posterPreviewMovie ? (
            <p className={posterPreviewToolbarInfoClassName} style={posterPreviewToolbarInfoStyle}>
              {isScopedPosterUploadOpen && isPosterApplying ? (
                <span className="inline-block w-[11ch] text-left tabular-nums leading-5">
                  {`Applying${'.'.repeat(applyingDots)}`}
                </span>
              ) : isScopedPosterUploadOpen && pendingPosterUrl ? (
                <span className="tabular-nums leading-5">Ready</span>
              ) : isFilmDnaOpen ? (
                <span className="leading-5">
                  {isFilmDnaEmpty
                    ? 'No Film DNA found for this film yet.'
                    : 'Press ESC to exit Film DNA'}
                </span>
              ) : isInfoMode ? (
                <span className="leading-5">Press ESC to exit info</span>
              ) : isPreviewToolbarInfoCompact ? (
                <span className="leading-5">{posterPreviewZoomHintText}</span>
              ) : (
                <>
                  {previewNaturalSize.w} × {previewNaturalSize.h},{' '}
                  {inferPosterImageFormatLabel(
                    getPosterPreviewDisplayedSrc(
                      posterPreviewMovie,
                      pendingPosterUrl,
                      isScopedPosterUploadOpen,
                      posterSignFailedIds.has(posterPreviewMovie.id),
                    ),
                  )}
                  {posterPreviewZoomHintSuffix}
                </>
              )}
            </p>
          ) : null}
          <span
            ref={previewToolbarFullLabelMeasureRef}
            className="pointer-events-none invisible absolute left-0 top-0 -z-10 whitespace-nowrap text-[13px] font-medium leading-5 tabular-nums"
            aria-hidden
          >
            {posterPreviewFullToolbarLabel}
          </span>
          <span
            ref={previewToolbarHintMeasureRef}
            className="pointer-events-none invisible absolute left-0 top-0 -z-10 whitespace-nowrap text-[13px] font-medium leading-5 tabular-nums"
            aria-hidden
          >
            {posterPreviewZoomHintText}
          </span>
        </div>
        </div>

        <div
          ref={mainPreviewHostRef}
          className="relative flex-1 min-h-0 overflow-hidden"
        >
          {!isMoviesHydrated && viewMode === 'grid' ? (
            <LibraryLoadingWall
              className="z-[1]"
              posters={loadingWallPosters}
              trackWidthPx={libraryGridContentWidthPx}
              trackMarginLeftPx={libraryGridTrackMarginLeftPx}
              posterSizePx={posterSize}
              glowCssVars={loadingPosterGlowCssVars}
              glowEnabled={loadingPosterGlowSettings.glowEnabled}
              glowInteractionPreview="resting"
              isEmbeddedInIframe={detectEmbeddedInIframe()}
            />
          ) : null}
          <div
            ref={!isListViewRowsScrollSplit ? mainLibraryScrollRef : undefined}
            inert={isBackgroundInert || isPosterPreviewOpen ? true : undefined}
            className={`${
              isListViewRowsScrollSplit
                ? 'flex h-full min-h-0 flex-col overflow-hidden overflow-x-hidden'
                : `filmbase-scrollbar h-full min-h-0 overflow-x-hidden [scrollbar-gutter:stable] ${
                    isMainLibraryScrollOverflowLocked || isLibraryStartupToolbarLocked
                      ? 'overflow-hidden'
                      : 'overflow-y-auto'
                  }`
            } ${isBackgroundInert || isPosterPreviewOpen ? 'pointer-events-none cursor-default' : ''} ${
              !isMoviesHydrated ? 'pointer-events-none' : ''
            }`}
          >
        {/* Content area — vertical padding off while poster preview / 预告片 overlay 打开 */}
        <div
          className={
            isListViewRowsScrollSplit
              ? 'flex h-full min-h-0 flex-col px-0 pt-0 pb-0'
              : `pb-8 ${viewMode === 'list' ? 'pt-0 px-0' : 'pt-4 px-8'}`
          }
        >
          {viewMode === 'grid' ? (
            <LibraryGridGeometryProbe ref={libraryGridProbeRef} posterSizePx={posterSize} />
          ) : null}
          {isMoviesHydrated ? (
            <>
          {isListViewRowsScrollSplit ? (
            <div className="filmbase-list-view-layered relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {filteredMovies.length > 0 ? (
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 z-[70]"
                  style={{ height: LIST_VIEW_TABLE_HEADER_HEIGHT_PX }}
                  aria-hidden={false}
                >
                  <div className="pointer-events-auto flex h-full flex-col justify-center bg-[#121212]/70 backdrop-blur-md">
              <div
                className={`filmbase-list-view-header-grid ${LIST_VIEW_TABLE_GRID_CLASS} h-full w-full min-w-0 px-0 text-[12px] leading-5 font-bold tracking-widest text-white/40 items-center`}
              >
                <div className="flex min-h-5 min-w-0 shrink-0 items-center justify-center overflow-visible pl-8 leading-5">
                  <span className={`block w-[100px] max-w-full text-center transition-transform duration-300 ease-out ${isEditing ? 'translate-x-[44px]' : ''}`}>Poster</span>
                </div>
                <div className={`relative h-full transition-[margin-left,width] duration-300 ease-out ${isEditing ? 'ml-[44px] w-[calc(100%-44px)]' : ''}`}>
                  <button
                    type="button"
                    onClick={() => setIsSortDropdownOpen(!isSortDropdownOpen)}
                    className={`group flex h-full w-full cursor-pointer items-center gap-1.5 pl-10 leading-5 text-white transition-opacity duration-300 active:opacity-80 ${isSortDropdownOpen ? 'opacity-40 hover:opacity-40' : 'opacity-40 hover:opacity-100'}`}
                  >
                    <span>
                      {sortMode === 'title-asc'
                        ? 'Title · A–Z'
                        : sortMode === 'title-desc'
                          ? 'Title · Z–A'
                          : sortMode === 'duration-desc'
                            ? 'Duration · Longest'
                            : sortMode === 'duration-asc'
                              ? 'Duration · Shortest'
                              : 'Title'}
                    </span>
                    <img draggable={false}
                      src={isSortDropdownOpen ? LIST_HEADER_SORT_ICON.menuOpen : LIST_HEADER_SORT_ICON.menuClosed}
                      alt=""
                      width={10}
                      height={10}
                      className="pointer-events-none h-[10px] w-[10px] shrink-0"
                    />
                  </button>

                  <AnimatePresence>
                    {isSortDropdownOpen && (
                      <>
                        <div 
                          className="fixed inset-0 z-40" 
                          onClick={() => setIsSortDropdownOpen(false)} 
                        />
                        <motion.div
                          initial={{ opacity: 0, y: 10, scale: 0.95 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 10, scale: 0.95 }}
                          className="absolute top-full left-[25px] z-50 mt-3 w-[220px] overflow-hidden rounded-2xl border border-white/10 bg-[#1F1F1F] py-[10px] shadow-2xl"
                        >
                          <div className="px-3.5 pb-1.5 pt-2 text-[12px] font-bold uppercase tracking-wider text-white/35">
                            TITLE
                          </div>
                          {[
                            { id: 'title-asc', label: 'A–Z' },
                            { id: 'title-desc', label: 'Z–A' },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSortMode(opt.id as any);
                                setIsSortDropdownOpen(false);
                              }}
                              className={`flex h-9 min-h-[34px] w-full items-center justify-between px-3.5 text-left text-[13px] leading-normal tracking-normal transition-colors hover:bg-white/[0.06] ${
                                sortMode === opt.id
                                  ? 'font-bold text-white hover:text-white'
                                  : 'font-medium text-white/65 hover:text-white/90'
                              }`}
                            >
                              {opt.label}
                              {sortMode === opt.id ? (
                                <Check size={12} className="shrink-0 text-white opacity-90" aria-hidden />
                              ) : null}
                            </button>
                          ))}

                          <div className="my-1.5 border-t border-white/[0.08]" role="presentation" />
                          <div className="px-3.5 pb-1.5 pt-2 text-[12px] font-bold uppercase tracking-wider text-white/35">
                            DURATION
                          </div>
                          {[
                            { id: 'duration-desc', label: 'Longest' },
                            { id: 'duration-asc', label: 'Shortest' },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSortMode(opt.id as any);
                                setIsSortDropdownOpen(false);
                              }}
                              className={`flex h-9 min-h-[34px] w-full items-center justify-between px-3.5 text-left text-[13px] leading-normal tracking-normal transition-colors hover:bg-white/[0.06] ${
                                sortMode === opt.id
                                  ? 'font-bold text-white hover:text-white'
                                  : 'font-medium text-white/65 hover:text-white/90'
                              }`}
                            >
                              {opt.label}
                              {sortMode === opt.id ? (
                                <Check size={12} className="shrink-0 text-white opacity-90" aria-hidden />
                              ) : null}
                            </button>
                          ))}

                        </motion.div>
                      </>
                    )}
                  </AnimatePresence>
                </div>
                <span className="flex min-h-5 items-center justify-center text-center leading-5">Director</span>
                <span className="flex min-h-5 items-center justify-center text-center leading-5">Starring</span>
                <button 
                  type="button"
                  onClick={() => setSortMode(sortMode === 'imdb-desc' ? 'imdb-asc' : 'imdb-desc')}
                  className="group relative flex h-full min-h-5 cursor-pointer items-center justify-center gap-1.5 leading-5 text-white transition-opacity duration-300 active:opacity-80"
                  aria-label="Sort by IMDb rating"
                >
                  {/** 与列表行 hover 同：18px 高、60×32 等比宽 */}
                  <span className="relative inline-block h-[18px] w-[calc(18px*60/32)] shrink-0">
                    <img draggable={false}
                      src={LIST_HEADER_RATINGS_ICON.imdbWordmark}
                      alt=""
                      width={60}
                      height={32}
                      decoding="async"
                      className={`pointer-events-none absolute left-1/2 top-1/2 h-[18px] w-auto max-w-none -translate-x-1/2 -translate-y-1/2 object-contain transition-opacity duration-300 ${sortMode.startsWith('imdb') ? 'opacity-0' : 'opacity-40 group-hover:opacity-0'}`}
                    />
                    <img draggable={false}
                      src={LIST_HEADER_RATINGS_ICON.imdbBadgeColor}
                      alt=""
                      width={60}
                      height={32}
                      decoding="async"
                      className={`pointer-events-none absolute left-1/2 top-1/2 h-[18px] w-auto max-w-none -translate-x-1/2 -translate-y-1/2 object-contain transition-opacity duration-300 ${sortMode.startsWith('imdb') ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                    />
                  </span>
                  <img draggable={false}
                    src={sortMode.startsWith('imdb')
                      ? sortMode === 'imdb-desc' ? LIST_HEADER_SORT_ICON.descending : LIST_HEADER_SORT_ICON.ascending
                      : LIST_HEADER_SORT_ICON.neutral}
                    alt=""
                    width={10}
                    height={10}
                    className={`pointer-events-none h-[10px] w-[10px] shrink-0 transition-opacity duration-300 ${sortMode.startsWith('imdb') ? 'opacity-100' : 'opacity-40 group-hover:opacity-100'}`}
                  />
                </button>
                <button 
                  type="button"
                  onClick={() => setSortMode(sortMode === 'rt-desc' ? 'rt-asc' : 'rt-desc')}
                  className="group relative flex h-full min-h-5 cursor-pointer items-center justify-center gap-1.5 leading-5 text-white opacity-40 transition-opacity duration-300 hover:opacity-100 active:opacity-80"
                  aria-label="Sort by Rotten Tomatoes"
                >
                  <span className="relative inline-block h-[18px] w-[18px] shrink-0">
                    <img draggable={false}
                      src={LIST_HEADER_RATINGS_ICON.rt}
                      alt=""
                      width={32}
                      height={32}
                      decoding="async"
                      className="pointer-events-none absolute inset-0 m-auto h-[18px] w-[18px] object-contain"
                    />
                  </span>
                  <img draggable={false}
                    src={sortMode.startsWith('rt')
                      ? sortMode === 'rt-desc' ? LIST_HEADER_SORT_ICON.descending : LIST_HEADER_SORT_ICON.ascending
                      : LIST_HEADER_SORT_ICON.neutral}
                    alt=""
                    width={10}
                    height={10}
                    className="pointer-events-none h-[10px] w-[10px] shrink-0"
                  />
                </button>
                <button 
                  type="button"
                  onClick={() => setSortMode(sortMode === 'personal-desc' ? 'personal-asc' : 'personal-desc')}
                  className="group flex h-full min-h-5 cursor-pointer items-center justify-start gap-1.5 leading-5 text-white opacity-40 transition-opacity duration-300 hover:opacity-100 active:opacity-80"
                  aria-label="Sort by My Rating"
                >
                  <span className="text-[12px] font-bold tracking-widest whitespace-nowrap leading-5">My Rating</span>
                  <img draggable={false}
                    src={sortMode.startsWith('personal')
                      ? sortMode === 'personal-desc' ? LIST_HEADER_SORT_ICON.descending : LIST_HEADER_SORT_ICON.ascending
                      : LIST_HEADER_SORT_ICON.neutral}
                    alt=""
                    width={10}
                    height={10}
                    className="pointer-events-none h-[10px] w-[10px] shrink-0"
                  />
                </button>
              </div>
                  </div>
                </div>
              ) : null}
              <div
                ref={mainLibraryScrollRef}
                onScroll={(event) => syncListScrollbarMetrics(event.currentTarget)}
                className={`filmbase-scrollbar filmbase-list-scrollbar-native-hidden filmbase-list-view-rows-scroll min-h-0 flex-1 overflow-x-hidden pb-8 [scrollbar-gutter:stable] ${isMainLibraryScrollOverflowLocked ? 'overflow-hidden' : 'overflow-y-auto'}`}
                style={
                  filteredMovies.length > 0
                    ? { paddingTop: LIST_VIEW_TABLE_HEADER_HEIGHT_PX }
                    : undefined
                }
              >
          <AnimatePresence mode="sync">
            <motion.div 
              ref={viewMode === 'grid' ? posterGridRef : undefined}
              className={viewMode === 'grid' ? 'grid gap-x-6 gap-y-10 pt-12' : 'flex flex-col gap-0'}
              style={viewMode === 'grid' ? { 
                gridTemplateColumns: `repeat(auto-fill, minmax(${posterSize}px, 1fr))` 
              } : {}}
            >
              {filteredMovies.map((movie, posterListIndex) => (
                <MovieCard 
                  key={movie.id} 
                  movie={movie} 
                  posterListIndex={posterListIndex}
                  size={posterSize} 
                  viewMode={viewMode} 
                  isEditing={isEditing}
                  registerLibraryItemEl={(el) => registerMovieLibraryItemEl(movie.id, el)}
                  onRequestDelete={() => setDeleteMovieConfirm(movie)}
                  onRatingChange={(rating) => handleRatingChange(movie.id, rating)}
                  onPlayTrailer={() => {
                    setSelectedMovie(movie);
                    setModalMode('trailer');
                  }}
                  onShowPoster={() => {
                    setSelectedMovie(movie);
                    setModalMode('poster');
                  }}
                  isPreviewEnterSourceActive={activePreviewSourceKey === movie.id}
                  onOpenPosterPreview={(el, enableSourceHero) =>
                    openPosterPreviewFromElement(movie, el, enableSourceHero)
                  }
                  posterSignFailed={posterSignFailedIds.has(movie.id)}
                />
              ))}
            </motion.div>
          </AnimatePresence>
          
          {filteredMovies.length === 0 && (
            <div
              className="flex min-h-[48vh] flex-col items-center justify-center gap-3 text-white/35"
              role="status"
              aria-live="polite"
            >
              <div className="relative h-8 w-8 shrink-0" aria-hidden>
                <img
                  draggable={false}
                  src="/icons/no-films.svg"
                  alt=""
                  width={32}
                  height={32}
                  className="absolute inset-0 h-full w-full object-contain pointer-events-none"
                  decoding="async"
                />
              </div>
              <p className="text-sm font-medium tracking-wide">
                No films found matching your search
              </p>
            </div>
          )}
              </div>
              {filteredMovies.length > 0 &&
              listScrollbarMetrics.scrollHeight > listScrollbarMetrics.clientHeight ? (
                <div
                  className="pointer-events-auto absolute bottom-0 right-0 z-[80] w-2 touch-none cursor-default"
                  style={{ top: LIST_VIEW_TABLE_HEADER_HEIGHT_PX }}
                  onPointerDown={handleListScrollbarTrackPointerDown}
                >
                  <div
                    className="pointer-events-auto absolute right-px top-0 w-[6px] cursor-default"
                    style={{
                      height: listScrollbarThumbHeight,
                      transform: `translateY(${listScrollbarThumbTranslateY}px)`,
                    }}
                    onPointerDown={handleListScrollbarThumbPointerDown}
                    onPointerEnter={() => setIsListScrollbarHovered(true)}
                    onPointerLeave={() => setIsListScrollbarHovered(false)}
                  >
                    <div
                      className={`pointer-events-none h-full w-full rounded-[999px] ${
                        isListScrollbarHovered || isListScrollbarDragging
                          ? 'bg-white/[0.28]'
                          : 'bg-white/[0.18]'
                      }`}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <>
          <AnimatePresence mode="sync">
            <motion.div 
              ref={viewMode === 'grid' ? posterGridRef : undefined}
              className={viewMode === 'grid' ? 'grid gap-x-6 gap-y-10 pt-12' : 'flex flex-col gap-0'}
              style={viewMode === 'grid' ? { 
                gridTemplateColumns: `repeat(auto-fill, minmax(${posterSize}px, 1fr))` 
              } : {}}
            >
              {filteredMovies.map((movie, posterListIndex) => (
                <MovieCard 
                  key={movie.id} 
                  movie={movie} 
                  posterListIndex={posterListIndex}
                  size={posterSize} 
                  viewMode={viewMode} 
                  isEditing={isEditing}
                  registerLibraryItemEl={(el) => registerMovieLibraryItemEl(movie.id, el)}
                  onRequestDelete={() => setDeleteMovieConfirm(movie)}
                  onRatingChange={(rating) => handleRatingChange(movie.id, rating)}
                  onPlayTrailer={() => {
                    setSelectedMovie(movie);
                    setModalMode('trailer');
                  }}
                  onShowPoster={() => {
                    setSelectedMovie(movie);
                    setModalMode('poster');
                  }}
                  isPreviewEnterSourceActive={activePreviewSourceKey === movie.id}
                  onOpenPosterPreview={(el, enableSourceHero) =>
                    openPosterPreviewFromElement(movie, el, enableSourceHero)
                  }
                  posterSignFailed={posterSignFailedIds.has(movie.id)}
                />
              ))}
            </motion.div>
          </AnimatePresence>
          {filteredMovies.length === 0 && (
            <div
              className="flex min-h-[48vh] flex-col items-center justify-center gap-3 text-white/35"
              role="status"
              aria-live="polite"
            >
              <div className="relative h-8 w-8 shrink-0" aria-hidden>
                <img
                  draggable={false}
                  src="/icons/no-films.svg"
                  alt=""
                  width={32}
                  height={32}
                  className="absolute inset-0 h-full w-full object-contain pointer-events-none"
                  decoding="async"
                />
              </div>
              <p className="text-sm font-medium tracking-wide">
                No films found matching your search
              </p>
            </div>
          )}
            </>
          )}
            </>
          ) : null}
        </div>
          </div>

      {/* 预告片：仅覆盖主内容区（与海报预览同宿主），侧栏/顶栏可点且先关预告片 */}
      <AnimatePresence>
        {selectedMovie && modalMode === 'trailer' && !isPreviewTrailerPlaying && (
          <motion.div
            key={`trailer-overlay-${selectedMovie.id}`}
            inert={isEditTrailerModalOpen ? true : undefined}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MAIN_MODAL_OVERLAY_TRANSITION}
            className={`absolute inset-0 z-[106] flex h-full min-h-0 items-center justify-center overflow-hidden p-4 md:p-8 ${
              isEditTrailerModalOpen ? 'pointer-events-none cursor-default' : ''
            }`}
          >
            {/** 预告片叠层：纯视觉压暗与模糊，不命中指针。 */}
            <div
              className="pointer-events-none absolute inset-0 z-0 bg-black/35 backdrop-blur-[6px]"
              aria-hidden
            />
            {/** 预告片叠层：空白处点按关闭，并阻断穿透滚动。 */}
            <div
              className="absolute inset-0 z-[1] cursor-default"
              onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                setSelectedMovie(null);
              }}
              onWheel={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchMove={(e) => e.preventDefault()}
            />
            <div className="pointer-events-none relative z-[2] flex w-full max-w-5xl flex-col items-center gap-4">
              <motion.div
                key={`trailer-panel-${selectedMovie.id}`}
                initial={{ scale: 0.9, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.9, opacity: 0, y: 20 }}
                transition={MAIN_MODAL_PANEL_TRANSITION}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto relative aspect-video w-full cursor-default overflow-hidden bg-black shadow-[0_0_100px_rgba(255,255,255,0.1)]"
              >
                {(() => {
                  const embedUrl = getYouTubeEmbedUrl(selectedMovie.trailerUrl);
                  const isEmbeddable = embedUrl.includes('/embed/');
                  if (isEmbeddable) {
                    return (
                      <iframe
                        ref={trailerIframeRef}
                        src={getTrailerEmbedSrc(selectedMovie.trailerUrl)}
                        title={`${selectedMovie.title} Trailer`}
                        className="h-full w-full border-none"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    );
                  }
                  return (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-8 text-center">
                      <Film size={48} className="mb-4 text-white/20" />
                      <h3 className="mb-2 text-xl font-bold">Trailer Not Found</h3>
                      <p className="mb-6 text-white/60">{"We couldn't find a direct trailer for this film."}</p>
                      <a
                        href={selectedMovie.trailerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 rounded-full bg-white px-8 py-3 font-bold text-black transition-colors hover:bg-white/90"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Search on YouTube
                      </a>
                    </div>
                  );
                })()}
              </motion.div>
              <motion.button
                key={`trailer-edit-url-${selectedMovie.id}`}
                type="button"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 12 }}
                transition={MAIN_MODAL_PANEL_TRANSITION}
                onClick={(e) => {
                  e.stopPropagation();
                  openEditTrailerModal();
                }}
                className="pointer-events-auto group/edittrailer inline-flex h-9 cursor-pointer items-center gap-2 rounded-full bg-white/10 px-4 py-0 text-[12px] font-bold tracking-widest text-white/60 transition-colors hover:bg-white/20 hover:text-white"
                title="Edit Trailer URL"
              >
                <span className="block h-4 w-4 shrink-0">
                  <img draggable={false}
                    src="/icons/edit-trailer-url.svg"
                    alt=""
                    width={16}
                    height={16}
                    className="pointer-events-none h-4 w-4 select-none opacity-40 transition-opacity duration-150 ease-out group-hover/edittrailer:opacity-100"
                    decoding="async"
                    aria-hidden
                  />
                </span>
                Edit Trailer URL
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 大图海报预览：仅覆盖主内容滚动区（侧栏与顶栏在 overlay 外，可点且先关预览） */}
      <AnimatePresence>
        {isPosterPreviewOpen && posterPreviewMovie && (
          <motion.div
            ref={posterPreviewOverlayRef}
            tabIndex={-1}
            initial={previewSourceHeroRequest ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-[105] flex h-full min-h-0 items-center justify-center overflow-hidden outline-none focus:outline-none focus-visible:outline-none"
          >
            {/** 海报预览：纯视觉压暗与模糊，不命中指针。 */}
            <div
              className="pointer-events-none absolute inset-0 z-0 bg-black/35 backdrop-blur-[6px]"
              aria-hidden
            />
            {/** 海报预览：空白处点按关闭；滚轮/触摸仅在此层拦截穿透滚动。 */}
            <div
              className="absolute inset-0 z-[1]"
              onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                if (isPosterPreviewEnterAnimating) return;
                if (isAwaitingPosterApplyConfirm || isPosterPreviewSubModeActive) return;
                if (isPreviewTrailerPlaying) {
                  setIsPreviewTrailerPlaying(false);
                  if (!isEditTrailerModalOpen) setSelectedMovie(null);
                  return;
                }
                if (isVhs3dOpen) return;
                closePosterPreview();
              }}
              onWheel={(e) => {
                // 预览打开时阻止底层主内容滚动；缩放仅由滑块/快捷键控制。
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchMove={(e) => e.preventDefault()}
            />
            <div className="pointer-events-none relative z-[2] box-border flex h-full min-h-0 w-full max-w-full items-center justify-center px-4 sm:px-6">
              <div
                ref={posterPreviewFrameRef}
                className="pointer-events-none relative shrink-0 overflow-hidden"
                style={(() => {
                  const size = posterPreviewLayout
                    ? {
                        width: posterPreviewLayout.maxW,
                        height: posterPreviewLayout.maxH,
                      }
                    : previewPosterFrameFallback
                      ? {
                          width: previewPosterFrameFallback.maxW,
                          height: previewPosterFrameFallback.maxH,
                        }
                      : { width: 'min(100%, 560px)', height: 'min(85dvh, 920px)' };
                  const reduceMotion =
                    typeof window !== 'undefined' &&
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                  return {
                    ...size,
                    transform:
                      isPreviewTrailerPlaying || isVhs3dOpen ? 'translateX(100vw)' : 'translateX(0px)',
                    transition: `transform ${reduceMotion ? 0 : POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}`,
                  };
                })()}
                onWheel={(e) => {
                  if (isPosterPreviewEnterAnimating) return;
                  if (isPosterPreviewSubModeActive) return;
                  const L = posterPreviewLayoutRef.current;
                  if (!L?.needsPan) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setPreviewPan((prev) => {
                    const maxX = Math.max(0, (L.dispW - L.maxW) / 2);
                    const maxY = Math.max(0, (L.dispH - L.maxH) / 2);
                    return {
                      x: Math.max(-maxX, Math.min(maxX, prev.x - e.deltaX)),
                      y: Math.max(-maxY, Math.min(maxY, prev.y - e.deltaY)),
                    };
                  });
                }}
              >
                  <img draggable={false}
                    ref={previewPosterImgRef}
                    src={
                      getPosterPreviewDisplayedSrc(
                        posterPreviewMovie,
                        pendingPosterUrl,
                        isScopedPosterUploadOpen,
                        posterSignFailedIds.has(posterPreviewMovie.id),
                      ) || undefined
                    }
                    onError={() => {
                      if (!isPublicStoragePosterUrl(posterPreviewMovie.posterUrl)) return;
                      setPosterSignFailedIds((prev) => new Set(prev).add(posterPreviewMovie.id));
                    }}
                    alt={posterPreviewMovie.title}
                    referrerPolicy="no-referrer"
                    onPointerEnter={() => {
                      previewPointerOverImgRef.current = true;
                    }}
                    onPointerLeave={() => {
                      previewPointerOverImgRef.current = false;
                    }}
                    className={`max-h-none max-w-none select-none object-contain${isPosterPreviewEnterAnimating || isPosterPreviewSubModeActive ? ' pointer-events-none' : ' pointer-events-auto'}`}
                    style={(() => {
                      // Preview → Library 收缩 FLIP：最高优先级，覆盖正常 Fit 布局。
                      // element 持有 target（卡片小矩形），初始反向 transform 置于 source（当前大矩形），
                      // run 后过渡 transform→none 收缩到卡片。
                      if (previewExitHeroGeometry) {
                        const { sourceLocalRect: s, targetLocalRect: t } = previewExitHeroGeometry;
                        const invertX = s.left - t.left;
                        const invertY = s.top - t.top;
                        const invertScaleX = s.width / t.width;
                        const invertScaleY = s.height / t.height;
                        return {
                          position: 'absolute' as const,
                          left: t.left,
                          top: t.top,
                          width: t.width,
                          height: t.height,
                          maxWidth: 'none',
                          maxHeight: 'none',
                          objectFit: 'cover' as const,
                          opacity: 1,
                          transform: previewExitHeroRun
                            ? 'none'
                            : `translate(${invertX}px, ${invertY}px) scale(${invertScaleX}, ${invertScaleY})`,
                          transformOrigin: 'top left',
                          transition: previewExitHeroRun
                            ? `transform ${POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}`
                            : 'none',
                          willChange: 'transform',
                          pointerEvents: 'none' as const,
                          cursor: 'default',
                        };
                      }
                      if (
                        previewSourceHeroRequest &&
                        !previewSourceHeroGeometry &&
                        isPosterPreviewEnterAnimating
                      ) {
                        return { opacity: 0, pointerEvents: 'none' as const };
                      }
                      if (previewSourceHeroGeometry && isPosterPreviewEnterAnimating) {
                        const { sourceLocalRect, targetLocalRect } = previewSourceHeroGeometry;
                        const invertX = sourceLocalRect.left - targetLocalRect.left;
                        const invertY = sourceLocalRect.top - targetLocalRect.top;
                        const invertScaleX = sourceLocalRect.width / targetLocalRect.width;
                        const invertScaleY = sourceLocalRect.height / targetLocalRect.height;
                        return {
                          position: 'absolute' as const,
                          left: targetLocalRect.left,
                          top: targetLocalRect.top,
                          width: targetLocalRect.width,
                          height: targetLocalRect.height,
                          maxWidth: 'none',
                          maxHeight: 'none',
                          objectFit: 'cover' as const,
                          opacity: 1,
                          transform: posterPreviewEnterRun
                            ? 'none'
                            : `translate(${invertX}px, ${invertY}px) scale(${invertScaleX}, ${invertScaleY})`,
                          transformOrigin: 'top left',
                          transition: posterPreviewEnterRun
                            ? `transform ${POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}`
                            : 'none',
                          willChange: 'transform',
                          cursor: 'default',
                        };
                      }
                      // Film DNA exit FLIP: animate real poster from center-node position to target.
                      if (dnaExitHeroGeometry) {
                        const { sourceLocalRect: s, targetLocalRect: t } = dnaExitHeroGeometry;
                        const invertX = s.left - t.left;
                        const invertY = s.top - t.top;
                        const invertScaleX = s.width / t.width;
                        const invertScaleY = s.height / t.height;
                        return {
                          position: 'absolute' as const,
                          left: t.left,
                          top: t.top,
                          width: t.width,
                          height: t.height,
                          maxWidth: 'none',
                          maxHeight: 'none',
                          objectFit: 'cover' as const,
                          opacity: 1,
                          transform: dnaExitHeroRun
                            ? 'none'
                            : `translate(${invertX}px, ${invertY}px) scale(${invertScaleX}, ${invertScaleY})`,
                          transformOrigin: 'top left',
                          transition: dnaExitHeroRun
                            ? `transform ${POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}`
                            : 'none',
                          willChange: 'transform',
                          cursor: 'default',
                        };
                      }
                      const enter = getPosterPreviewEnterVisual(
                        isPosterPreviewEnterAnimating,
                        posterPreviewEnterRun,
                      );
                      const panTransform = (px: number, py: number) =>
                        `translate(calc(-50% + ${px}px), calc(-50% + ${py}px)) scale(${enter.scale})`;
                      // Film DNA morph: hide preview poster while DNA is active; restore on exit.
                      // Only used on the fallback path (no FLIP geometry available).
                      const dnaOpacity = isFilmDnaOpen
                        ? (isFilmDnaExiting ? 1 : 0)
                        : undefined;
                      const dnaTransition = isFilmDnaOpen
                        ? isFilmDnaExiting
                          ? 'opacity 0.07s ease-in 0.28s'
                          : 'opacity 0.35s cubic-bezier(0.2, 0, 0, 1)'
                        : undefined;
                      if (posterPreviewLayout) {
                        return {
                          position: 'absolute' as const,
                          left: '50%',
                          top: '50%',
                          width: posterPreviewLayout.dispW,
                          height: posterPreviewLayout.dispH,
                          maxWidth: 'none',
                          maxHeight: 'none',
                          opacity: dnaOpacity ?? enter.opacity,
                          transform: panTransform(previewPan.x, previewPan.y),
                          transition: dnaTransition ?? enter.transition,
                          cursor: isPosterPreviewSubModeActive
                            ? 'default'
                            : isPreviewDragging && posterPreviewLayout.needsPan
                              ? 'grabbing'
                              : isPreviewZoomOutCursor
                                ? 'zoom-out'
                                : 'zoom-in',
                        };
                      }
                      if (previewPosterFrameFallback) {
                        return {
                          position: 'absolute' as const,
                          left: '50%',
                          top: '50%',
                          width: previewPosterFrameFallback.dispW,
                          height: previewPosterFrameFallback.dispH,
                          maxWidth: 'none',
                          maxHeight: 'none',
                          opacity: dnaOpacity ?? enter.opacity,
                          transform: panTransform(previewPan.x, previewPan.y),
                          transition: dnaTransition ?? enter.transition,
                          cursor: isPosterPreviewSubModeActive
                            ? 'default'
                            : isPreviewDragging &&
                                (previewPosterFrameFallback.dispW >
                                  previewPosterFrameFallback.maxW + 0.5 ||
                                  previewPosterFrameFallback.dispH >
                                    previewPosterFrameFallback.maxH + 0.5)
                              ? 'grabbing'
                              : previewPosterFrameFallback.dispW >
                                    previewPosterFrameFallback.maxW + 0.5 ||
                                  previewPosterFrameFallback.dispH >
                                    previewPosterFrameFallback.maxH + 0.5
                                ? previewPosterFrameFallback.s >= 1 - 1e-6
                                  ? 'zoom-out'
                                  : 'zoom-in'
                                : 'zoom-in',
                        };
                      }
                      return {
                        width: '100%',
                        height: '100%',
                        objectFit: 'contain' as const,
                        opacity: dnaOpacity ?? enter.opacity,
                        transform: `scale(${enter.scale})`,
                        transition: dnaTransition ?? enter.transition,
                        cursor: isPosterPreviewSubModeActive ? 'default' : 'wait',
                      };
                    })()}
                    onTransitionEnd={(e) => {
                      if (e.target !== e.currentTarget) return;
                      // 返回 Library 的收缩 FLIP 结束 → 真正关闭。
                      if (previewExitHeroGeometry && previewExitHeroRun) {
                        if (e.propertyName !== 'transform') return;
                        finishPreviewExitShrink();
                        return;
                      }
                      if (!isPosterPreviewEnterAnimating) return;
                      if (!posterPreviewEnterRun) return;
                      if (
                        e.propertyName !== 'opacity' &&
                        e.propertyName !== 'transform' &&
                        e.propertyName !== 'left' &&
                        e.propertyName !== 'top' &&
                        e.propertyName !== 'width' &&
                        e.propertyName !== 'height'
                      ) return;
                      finishPosterPreviewEnter();
                    }}
                    onLoad={(e) => {
                      const el = e.currentTarget;
                      const loadedSrc = el.currentSrc?.trim() ?? '';
                      if (loadedSrc) setPreviewPosterLiveSrc(loadedSrc);
                      if (isPosterPreviewEnterAnimating && previewNaturalSize) return;
                      const nw = el.naturalWidth;
                      const nh = el.naturalHeight;
                      if (nw <= 0 || nh <= 0) return;
                      setPreviewNaturalSize({ w: nw, h: nh });
                      const host = mainPreviewHostRef.current;
                      const rect = host?.getBoundingClientRect();
                      const pad = POSTER_PREVIEW_LAYOUT_PAD_PX;
                      const cw = rect && rect.width > 0 ? rect.width : 800;
                      const ch = rect && rect.height > 0 ? rect.height : 600;
                      const maxW = Math.max(80, cw - pad * 2);
                      const maxH = Math.max(80, ch - pad * 2);
                      const sFill = getPreviewFillScale(nw, nh, maxW, maxH);
                      const minPct = getPreviewSliderMinPercent(sFill);
                      setPreviewSliderPercent(minPct);
                      setPreviewPan({ x: 0, y: 0 });
                      setPreviewLayoutTick((t) => t + 1);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isPosterPreviewEnterAnimating) return;
                      if (isPosterPreviewSubModeActive) return;
                      if (previewDragRef.current.moved) {
                        previewDragRef.current.moved = false;
                        return;
                      }
                      const L = posterPreviewLayoutRef.current;
                      if (!L) return;
                      if (previewSliderInteractionLockedRef.current) return;
                      const { fitPct, fitWidthPct } = previewSliderRangeRef.current;
                      const cur = previewSliderPercentRef.current;
                      const { next, panReset } = getNextPosterPreviewClickPercent(
                        cur,
                        fitPct,
                        fitWidthPct,
                      );
                      const nextClamped = Math.min(100, Math.max(fitPct, next));
                      if (panReset) {
                        setPreviewSliderPercent(nextClamped);
                        setPreviewPan({ x: 0, y: 0 });
                        return;
                      }
                      const sOld = L.s;
                      const sNew = getPreviewDisplayScaleFromSlider(
                        L.sFill,
                        nextClamped,
                        L.sCap,
                      );
                      if (sOld <= 1e-9) return;
                      const targetScale = sNew / sOld;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const offsetX = e.clientX - (rect.left + rect.width / 2);
                      const offsetY = e.clientY - (rect.top + rect.height / 2);
                      let nextPanX = -offsetX * (targetScale - 1);
                      let nextPanY = -offsetY * (targetScale - 1);
                      const dispWNew = L.nw * sNew;
                      const dispHNew = L.nh * sNew;
                      const maxPanX = Math.max(0, (dispWNew - L.maxW) / 2);
                      const maxPanY = Math.max(0, (dispHNew - L.maxH) / 2);
                      nextPanX = Math.max(-maxPanX, Math.min(maxPanX, nextPanX));
                      nextPanY = Math.max(-maxPanY, Math.min(maxPanY, nextPanY));
                      setPreviewSliderPercent(nextClamped);
                      setPreviewPan({ x: nextPanX, y: nextPanY });
                    }}
                    onPointerDown={(e) => {
                      if (isPosterPreviewEnterAnimating) return;
                      if (isPosterPreviewSubModeActive) return;
                      const L = posterPreviewLayoutRef.current;
                      if (!L?.needsPan) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      previewDragRef.current = {
                        pointerId: e.pointerId,
                        startX: e.clientX,
                        startY: e.clientY,
                        startPanX: previewPan.x,
                        startPanY: previewPan.y,
                        moved: false,
                      };
                      setIsPreviewDragging(true);
                    }}
                    onPointerMove={(e) => {
                      const d = previewDragRef.current;
                      const L = posterPreviewLayoutRef.current;
                      if (!L?.needsPan || d.pointerId !== e.pointerId) return;
                      const dx = e.clientX - d.startX;
                      const dy = e.clientY - d.startY;
                      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
                      const maxX = Math.max(0, (L.dispW - L.maxW) / 2);
                      const maxY = Math.max(0, (L.dispH - L.maxH) / 2);
                      const nx = Math.max(-maxX, Math.min(maxX, d.startPanX + dx));
                      const ny = Math.max(-maxY, Math.min(maxY, d.startPanY + dy));
                      setPreviewPan({ x: nx, y: ny });
                    }}
                    onPointerUp={(e) => {
                      if (previewDragRef.current.pointerId !== e.pointerId) return;
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        /* ignore */
                      }
                      previewDragRef.current.pointerId = null;
                      setIsPreviewDragging(false);
                    }}
                    onPointerCancel={(e) => {
                      if (previewDragRef.current.pointerId !== e.pointerId) return;
                      previewDragRef.current.pointerId = null;
                      setIsPreviewDragging(false);
                    }}
                  />

                  {isFilmDnaOpen ? (
                    <div
                      role="region"
                      aria-label="Film DNA"
                      className="pointer-events-auto absolute inset-0 z-[25]"
                      onClick={(e) => e.stopPropagation()}
                      onWheel={(e) => e.stopPropagation()}
                    >
                      <Suspense fallback={null}>
                      <FilmDnaPanel
                        status={
                          filmDnaStatus === 'idle' ? 'loading' : filmDnaStatus
                        }
                        tree={filmDnaTree}
                        errorMessage={filmDnaError}
                        centerPosterUrl={
                          getPosterPreviewDisplayedSrc(
                            posterPreviewMovie,
                            pendingPosterUrl,
                            isScopedPosterUploadOpen,
                            posterSignFailedIds.has(posterPreviewMovie.id),
                          ) || previewPosterLiveSrc
                        }
                        centerTitle={posterPreviewMovie.title}
                        centerYear={posterPreviewMovie.year}
                        isExiting={isFilmDnaExiting}
                        enterScale={filmDnaEnterScale}
                        onPlayCenterTrailer={onPlayCenterTrailer}
                        onPlayNodeTrailer={onPlayNodeTrailer}
                        isLibraryNode={isFilmDnaNodeInLibrary}
                        onAddMovieNode={onAddMovieFromDnaNode}
                        onJumpToNode={onJumpToFilmDnaNode}
                        onJumpMoveComplete={onFilmDnaJumpMoveComplete}
                        isJumpActive={isFilmDnaJumpAnimating || filmDnaStatus === 'loading'}
                        disableCenterMorph={filmDnaLoadingReason === 'jump'}
                        loadingLabel={
                          filmDnaLoadingReason === 'jump'
                            ? 'Loading This Film’s DNA…'
                            : undefined
                        }
                        centerNodeRef={dnaCenterNodeRef}
                        exitHeroActive={!!dnaExitHeroGeometry}
                      />
                      </Suspense>
                    </div>
                  ) : isInfoMode ? (
                    <div
                      role="region"
                      aria-label="Film information"
                      className="filmbase-scrollbar-subtle filmbase-selectable-text pointer-events-auto absolute inset-0 z-[25] overflow-y-auto bg-black/85"
                      onClick={(e) => e.stopPropagation()}
                      onWheel={(e) => e.stopPropagation()}
                    >
                      <div className="flex min-h-full w-full flex-col items-center justify-center px-4 py-5">
                        <PosterPreviewInfoPlotBlock
                          plot={posterPreviewMovie.plot ?? ''}
                          genres={posterPreviewMovie.genre ?? []}
                        />
                        <PosterPreviewInfoCrewBlock
                          director={posterPreviewMovie.director ?? ''}
                          writer={posterPreviewMovie.writer ?? ''}
                        />
                        <PosterPreviewInfoCastBlock
                          movie={resolvePosterPreviewInfoCastSourceMovie(
                            posterPreviewMovie,
                            selectedMovie,
                            movies,
                          )}
                        />
                        <PosterPreviewInfoDetailsBlock movie={posterPreviewMovie} />
                      </div>
                    </div>
                  ) : null}

                  {/* Poster Preview 内 scoped Upload：仅底部 action bar，不重复渲染海报图层 */}
                  <AnimatePresence>
                    {isScopedPosterUploadOpen && (pendingPosterUrl || posterUploadError || isPosterApplying) ? (
                      <motion.div
                        key="poster-upload-bar"
                        initial={{ y: 24, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 24, opacity: 0 }}
                        onClick={(e) => e.stopPropagation()}
                        className="pointer-events-auto absolute left-0 right-0 bottom-0 z-20"
                      >
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-black/85 via-black/55 to-transparent" />
                        <div className="relative pointer-events-none flex flex-col gap-3 p-4">
                          {posterUploadError ? (
                            <div className="pointer-events-auto self-start rounded-md border border-red-400/20 bg-red-500/15 px-3 py-2 text-[12px] font-medium text-red-200">
                              {posterUploadError}
                            </div>
                          ) : null}

                          <div className="pointer-events-auto flex flex-wrap items-center justify-start gap-3 sm:justify-center">
                            {pendingPosterUrl ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isPosterApplying}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPendingPosterUrl(null);
                                    setPosterUploadError('');
                                  }}
                                  className="inline-flex h-9 items-center justify-center rounded-full bg-white/10 px-4 py-0 text-[12px] font-bold tracking-widest text-white/60 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-40"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isPosterApplying}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleUsePoster();
                                  }}
                                  className="inline-flex h-9 items-center gap-2 rounded-full bg-white/80 px-4 py-0 text-[12px] font-bold tracking-widest text-black shadow-xl transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  Apply
                                </button>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>

                  {/* Scoped Upload file input：预览打开时常驻挂载，供顶栏按钮同步 click() */}
                  <input
                    ref={posterFileInputRef}
                    id="poster-scoped-file-input"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onClick={(e) => {
                      e.stopPropagation();
                      e.currentTarget.value = '';
                    }}
                    onChange={(e) => {
                      e.stopPropagation();
                      setPosterUploadError('');
                      setPendingPosterUrl(null);
                      setIsScopedPosterUploadOpen(true);
                      void handlePosterFileChange(e.target.files?.[0]);
                    }}
                  />
              </div>
            </div>
            {!isSidebarOpen &&
            previewVhsSleeve &&
            !isVhs3dOpen &&
            !isPreviewTrailerPlaying &&
            !isPosterPreviewSubModeActive &&
            !isAwaitingPosterApplyConfirm &&
            !isPosterPreviewEnterAnimating ? (
              <div
                className="pointer-events-auto absolute bottom-5 left-5 z-[3]"
                onClick={(e) => e.stopPropagation()}
              >
                <VhsErrorBoundary resetKey={previewVhsSleeve.spreadUrl}>
                  <VhsSidebarEntry
                    sleeve={previewVhsSleeve}
                    hidden={false}
                    variant="floating"
                    onOpen={() => setIsVhs3dOpen(true)}
                  />
                </VhsErrorBoundary>
              </div>
            ) : null}
            {isVhs3dOpen && previewVhsSleeve ? (
              <div
                className={`absolute inset-0 z-[2] flex items-center justify-center ${
                  isPreviewTrailerPlaying ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
                style={(() => {
                  const reduceMotion =
                    typeof window !== 'undefined' &&
                    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                  return {
                    transform: isPreviewTrailerPlaying ? 'translateX(100vw)' : 'translateX(0px) scale(1)',
                    transition: `transform ${reduceMotion ? 0 : POSTER_PREVIEW_ENTER_TRANSITION_MS}ms ${POSTER_PREVIEW_ENTER_EASING}`,
                  };
                })()}
              >
                <div className="h-[min(78dvh,640px)] w-[min(78dvh,640px)]">
                  <VhsErrorBoundary
                    resetKey={previewVhsSleeve.spreadUrl}
                    onError={() => setIsVhs3dOpen(false)}
                  >
                    <Suspense fallback={null}>
                      <VhsBoxViewer
                        sleeve={previewVhsSleeve}
                        mode="stage"
                        autoSpin
                        onFallback={() => setIsVhs3dOpen(false)}
                      />
                    </Suspense>
                  </VhsErrorBoundary>
                </div>
              </div>
            ) : null}
            <AnimatePresence>
              {isPreviewTrailerPlaying && previewSidebarMovie ? (
                <PreviewSurfaceTrailer
                  movie={previewSidebarMovie}
                  onEditUrl={() => {
                    setSelectedMovie(previewSidebarMovie);
                    openEditTrailerModal();
                  }}
                  getEmbedUrl={getYouTubeEmbedUrl}
                  getEmbedSrc={getTrailerEmbedSrc}
                />
              ) : null}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add Movie Modal：仅主内容宿主区（与预告片/海报预览同 scope），侧栏与顶栏不被压暗 */}
      <AnimatePresence>
        {isAddModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MAIN_MODAL_OVERLAY_TRANSITION}
            onPointerDown={(e) => {
              if (!e.isPrimary) return;
              if (isAdding) return;
              addMovieBackdropCloseArmedRef.current = e.target === e.currentTarget;
            }}
            onPointerUp={(e) => {
              if (!e.isPrimary) return;
              if (isAdding) {
                addMovieBackdropCloseArmedRef.current = false;
                return;
              }
              if (addMovieBackdropCloseArmedRef.current && e.target === e.currentTarget) {
                closeAddMovieModal();
              }
              addMovieBackdropCloseArmedRef.current = false;
            }}
            className="absolute inset-0 z-[106] flex h-full min-h-0 cursor-default items-center justify-center overflow-hidden bg-black/45 p-4 backdrop-blur-[6px] md:p-8"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={MAIN_MODAL_PANEL_TRANSITION}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[420px] cursor-default bg-[#1F1F1F] border border-white/10 rounded-[24px] p-6 shadow-2xl"
            >
              <h2 className="text-[20px] font-semibold text-white mb-5 tracking-tight">
                Add New Film
              </h2>

              <div className="space-y-2">
                {addError && (
                  <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-3 py-2.5 rounded-[10px]">
                    {addError}
                  </div>
                )}
                <div className="relative">
                  <label className="block text-xs font-medium text-white/50 mb-2">
                    Search films by title
                  </label>
                  <div className="group/searchtitle relative w-full">
                    <img
                      draggable={false}
                      src="/icons/search.svg"
                      alt=""
                      width={16}
                      height={16}
                      className={`pointer-events-none absolute left-[9px] top-1/2 z-[1] h-4 w-4 -translate-y-1/2 select-none ${
                        isAdding ? 'opacity-10' : 'opacity-40'
                      }`}
                      decoding="async"
                      aria-hidden
                    />
                    <input
                      ref={addMovieTitleSearchInputRef}
                      type="text"
                      placeholder="e.g. blood dia"
                      value={newMovieTitle}
                      onChange={(e) => {
                        setNewMovieTitle(e.target.value);
                        setAddMovieSuggestionsDismissed(false);
                        if (addError) setAddError('');
                      }}
                      onKeyDown={(e) => {
                        const addMovieDropdownOpen =
                          !addMovieSuggestionsDismissed &&
                          newMovieTitle.trim().length >= 2 &&
                          (addMovieSearchLoading || addMovieSearchHits.length > 0);
                        const suggestionsVisible =
                          addMovieDropdownOpen && addMovieSearchHits.length > 0;

                        if (e.key === 'Escape' && addMovieDropdownOpen) {
                          e.preventDefault();
                          setAddMovieSuggestionsDismissed(true);
                          setAddMovieActiveSuggestionIndex(-1);
                          return;
                        }

                        if (
                          e.key === 'ArrowDown' &&
                          newMovieTitle.trim().length >= 2 &&
                          addMovieSearchHits.length > 0
                        ) {
                          e.preventDefault();
                          setAddMovieSuggestionsDismissed(false);
                          addMovieSuggestionKeyboardNavRef.current = true;
                          setAddMovieActiveSuggestionIndex((prev) => {
                            const n = addMovieSearchHits.length;
                            if (prev < 0) return 0;
                            return Math.min(prev + 1, n - 1);
                          });
                          return;
                        }
                        if (
                          e.key === 'ArrowUp' &&
                          newMovieTitle.trim().length >= 2 &&
                          addMovieSearchHits.length > 0
                        ) {
                          e.preventDefault();
                          setAddMovieSuggestionsDismissed(false);
                          addMovieSuggestionKeyboardNavRef.current = true;
                          setAddMovieActiveSuggestionIndex((prev) => (prev <= 0 ? -1 : prev - 1));
                          return;
                        }
                        if (
                          e.key === 'Enter' &&
                          suggestionsVisible &&
                          addMovieActiveSuggestionIndex >= 0
                        ) {
                          const hit = addMovieSearchHits[addMovieActiveSuggestionIndex];
                          if (!hit?.imdbId) return;
                          e.preventDefault();
                          fastAddMovieFromSearchHit(hit);
                        }
                      }}
                      disabled={isAdding}
                      className="w-full h-[40px] bg-black/30 border-2 border-transparent rounded-[20px] py-0 pl-8 pr-8 text-[13px] font-normal transition-all text-white shadow-inner placeholder:text-white/20 focus:border-[#E99896] focus:ring-0 focus:outline-none"
                    />
                    {newMovieTitle ? (
                      <ClearSearchButton
                        iconSize={16}
                        disabled={isAdding}
                        className="absolute right-[12px] top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center rounded-full disabled:pointer-events-none disabled:opacity-40"
                        onClear={() => {
                          addMovieSearchSeqRef.current += 1;
                          setNewMovieTitle('');
                          setAddMovieSearchHits([]);
                          setAddMovieSearchLoading(false);
                          setAddMovieSearchError('');
                          setAddMovieSuggestionsDismissed(true);
                          setAddMovieActiveSuggestionIndex(-1);
                          if (addError) setAddError('');
                          addMovieTitleSearchInputRef.current?.focus();
                        }}
                      />
                    ) : null}
                  </div>
                  {addMovieSearchError ? (
                    <p className="mt-1.5 ml-0.5 text-xs text-red-400/90">{addMovieSearchError}</p>
                  ) : null}
                  {!addMovieSuggestionsDismissed &&
                    newMovieTitle.trim().length >= 2 &&
                    (addMovieSearchLoading || addMovieSearchHits.length > 0) && (
                      <div
                        ref={addMovieSuggestionListRef}
                        className="filmbase-scrollbar-subtle absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-[10px] border border-white/10 bg-[#1F1F1F] py-1 shadow-xl shadow-black/40"
                        role="listbox"
                        aria-label="Film search suggestions"
                      >
                        {addMovieSearchLoading && addMovieSearchHits.length === 0 ? (
                          <div className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-white/50">
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent opacity-60" />
                            Searching…
                          </div>
                        ) : null}
                        {addMovieSearchHits.map((hit, idx) => {
                          const yearLabel = hit.year != null ? String(hit.year) : '—';
                          const directorLabel =
                            typeof hit.director === 'string' && hit.director.trim()
                              ? hit.director.trim()
                              : null;
                          const active = idx === addMovieActiveSuggestionIndex;
                          return (
                            <button
                              key={`${hit.tmdbId}-${hit.imdbId}`}
                              ref={(el) => {
                                addMovieSuggestionRowRefs.current[idx] = el;
                              }}
                              type="button"
                              role="option"
                              aria-selected={active}
                              disabled={isAdding}
                              onMouseDown={(ev) => {
                                ev.preventDefault();
                              }}
                              onMouseEnter={() => setAddMovieActiveSuggestionIndex(idx)}
                              onClick={() => fastAddMovieFromSearchHit(hit)}
                              className={`group/addsug flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                active ? 'bg-white/5' : 'hover:bg-white/5'
                              }`}
                            >
                              <div className="h-12 w-8 shrink-0 overflow-hidden rounded border border-white/10 bg-white/5">
                                {hit.posterUrl ? (
                                  <img draggable={false}
                                    src={hit.posterUrl}
                                    alt=""
                                    className="h-full w-full object-cover select-none"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center" aria-hidden>
                                    <Film className="h-4 w-4 text-white/25" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex w-full min-w-0 items-center gap-2">
                                  <AddMovieSuggestionTitle title={hit.title} active={active} />
                                  <img draggable={false}
                                    src="/icons/arrow-up-left.svg"
                                    alt=""
                                    width={16}
                                    height={16}
                                    decoding="async"
                                    aria-hidden
                                    className="pointer-events-none h-4 w-4 shrink-0 object-contain opacity-0 transition-opacity duration-150 group-hover/addsug:opacity-100"
                                  />
                                </div>
                                <div className={`text-[11px] leading-5 tabular-nums ${active ? 'text-white/75' : 'text-white/40 group-hover/addsug:text-white/75'}`}>
                                  {directorLabel ? (
                                    <span className="inline-flex items-center">
                                      <span>{yearLabel}</span>
                                      <span className="ml-2">{directorLabel}</span>
                                    </span>
                                  ) : (
                                    yearLabel
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                </div>

                {!isAddMovieImdbSectionExpanded ? (
                  <button
                    type="button"
                    disabled={isAdding}
                    onClick={() => {
                      setIsAddMovieImdbSectionExpanded(true);
                      window.requestAnimationFrame(() => {
                        addMovieImdbUrlInputRef.current?.focus();
                      });
                    }}
                    className="group/addimdblink flex w-full items-center justify-end text-xs font-medium text-white/50 transition-[color,opacity] duration-150 ease-out hover:text-white/70 hover:underline hover:underline-offset-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="mr-[20px] flex items-center gap-2 text-right">
                      <span className="relative inline-flex h-[14px] w-[14px] shrink-0" aria-hidden>
                        <img
                          draggable={false}
                          src="/icons/link.svg"
                          alt=""
                          width={14}
                          height={14}
                          decoding="async"
                          className="pointer-events-none absolute inset-0 h-[14px] w-[14px] object-contain opacity-100 transition-opacity duration-150 group-hover/addimdblink:opacity-0 group-disabled/addimdblink:opacity-100"
                        />
                        <img
                          draggable={false}
                          src="/icons/link-hover.svg"
                          alt=""
                          width={14}
                          height={14}
                          decoding="async"
                          className="pointer-events-none absolute inset-0 h-[14px] w-[14px] object-contain opacity-0 transition-opacity duration-150 group-hover/addimdblink:opacity-100 group-disabled/addimdblink:opacity-0"
                        />
                      </span>
                      <span>Use IMDb URL instead</span>
                    </span>
                  </button>
                ) : (
                  <motion.div
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.26, ease: [0.25, 0.1, 0.25, 1] }}
                  >
                    <label className="block text-xs font-medium text-white/50 mb-2">
                      IMDb film / TV URL
                    </label>
                    <input
                      ref={addMovieImdbUrlInputRef}
                      type="text"
                      placeholder="https://www.imdb.com/title/tt..."
                      value={newMovieUrl}
                      onChange={(e) => {
                        setNewMovieUrl(e.target.value);
                        if (addError) setAddError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newMovieUrl.trim()) {
                          e.preventDefault();
                          setIsImdbEntered(true);
                          document.getElementById('trailer-input')?.focus();
                        }
                      }}
                      onBlur={() => {
                        if (newMovieUrl.trim()) {
                          setIsImdbEntered(true);
                        }
                      }}
                      disabled={isAdding}
                      readOnly={isImdbEntered}
                      className={`input-modal-url-field !bg-black/30 !border-transparent focus:!border-white/40 ${isImdbEntered ? 'opacity-50 cursor-not-allowed' : ''}`}
                    />
                  </motion.div>
                )}

                <div>
                  <label className="block text-xs font-medium text-white/50 mb-2">
                    Trailer URL (optional)
                  </label>
                  <input
                    id="trailer-input"
                    type="text"
                    placeholder="YouTube URL, overrides auto-detected trailer"
                    value={newMovieTrailerUrl}
                    onChange={(e) => setNewMovieTrailerUrl(e.target.value)}
                    disabled={isAdding}
                    className="input-modal-url-field !bg-black/30 !border-transparent focus:!border-white/40"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 mt-8">
                <button onClick={closeAddMovieModal} disabled={isAdding}
                  className="h-9 px-5 rounded-[12px] text-sm font-medium text-white/60 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddMovie}
                  disabled={isAdding || !newMovieUrl.trim()}
                  className={`h-9 px-6 rounded-[12px] text-sm font-medium transition-all flex items-center gap-2 ${
                    isAdding || !newMovieUrl.trim()
                      ? 'bg-white/10 text-white/40 cursor-not-allowed'
                      : 'bg-white/80 text-black hover:bg-white shadow-xl'
                  }`}
                >
                  {isAdding ? (
                    <>
                      <div className="w-4 h-4 border-2 border-current border-t-transparent opacity-70 rounded-full animate-spin" />
                      Adding...
                    </>
                  ) : (
                    'Add'
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete movie confirmation：与 Add Movie / Edit Trailer 同遮罩与面板规范 */}
      <AnimatePresence>
        {deleteMovieConfirm && (
          <motion.div
            key={`delete-movie-overlay-${deleteMovieConfirm.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MAIN_MODAL_OVERLAY_TRANSITION}
            onPointerDown={(e) => {
              if (!e.isPrimary) return;
              deleteMovieBackdropCloseArmedRef.current = e.target === e.currentTarget;
            }}
            onPointerUp={(e) => {
              if (!e.isPrimary) return;
              if (deleteMovieBackdropCloseArmedRef.current && e.target === e.currentTarget) {
                setDeleteMovieConfirm(null);
              }
              deleteMovieBackdropCloseArmedRef.current = false;
            }}
            className="absolute inset-0 z-[106] flex h-full min-h-0 cursor-pointer items-center justify-center overflow-hidden bg-black/45 p-4 backdrop-blur-[6px] md:p-8"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={MAIN_MODAL_PANEL_TRANSITION}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[420px] cursor-default bg-[#1F1F1F] border border-white/10 rounded-[24px] p-6 shadow-2xl"
            >
              <h2 className="text-[20px] font-semibold text-white mb-5 tracking-tight">Delete film</h2>
              <p className="text-sm leading-relaxed text-white/70">
                Remove{' '}
                <span className="font-medium text-white/90">{deleteMovieConfirm.title}</span>
                {' from FilmBase? This cannot be undone.'}
              </p>
              <div className="flex items-center justify-end gap-3 mt-8">
                <button
                  type="button"
                  onClick={() => setDeleteMovieConfirm(null)}
                  className="h-9 px-5 rounded-[12px] text-sm font-medium text-white/60 hover:text-white hover:bg-white/5 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const m = deleteMovieConfirm;
                    setDeleteMovieConfirm(null);
                    handleDeleteMovie(m);
                  }}
                  className="h-9 px-6 rounded-[12px] text-sm font-medium bg-[#EA9794]/45 text-black hover:bg-[#EA9794] hover:text-black transition-colors shadow-xl"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit Trailer URL Modal：浮于预告片浮层之上（z=107 > trailer overlay z=104） */}
      <AnimatePresence>
        {isEditTrailerModalOpen && selectedMovie && (
          <motion.div
            key={`edit-trailer-overlay-${selectedMovie.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MAIN_MODAL_OVERLAY_TRANSITION}
            onPointerDown={(e) => {
              if (!e.isPrimary) return;
              if (isEditingTrailer) return;
              editTrailerBackdropCloseArmedRef.current = e.target === e.currentTarget;
            }}
            onPointerUp={(e) => {
              if (!e.isPrimary) return;
              if (isEditingTrailer) {
                editTrailerBackdropCloseArmedRef.current = false;
                return;
              }
              if (editTrailerBackdropCloseArmedRef.current && e.target === e.currentTarget) {
                setIsEditTrailerModalOpen(false);
                setEditTrailerError('');
              }
              editTrailerBackdropCloseArmedRef.current = false;
            }}
            className="absolute inset-0 z-[107] flex h-full min-h-0 cursor-default items-center justify-center overflow-hidden bg-black/25 p-4 md:p-8"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={MAIN_MODAL_PANEL_TRANSITION}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[420px] cursor-default bg-[#1F1F1F] border border-white/10 rounded-[24px] px-6 pt-6 pb-5 shadow-2xl"
            >
              <h2 className="text-[20px] font-semibold text-white mb-4 tracking-tight">Edit Trailer URL</h2>

              <div className="space-y-3">
                {editTrailerError && (
                  <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-3 py-2.5 rounded-[10px]">
                    {editTrailerError}
                  </div>
                )}
                <input
                  type="text"
                  placeholder="Paste a trailer URL"
                  value={editTrailerUrlInput}
                  onChange={(e) => {
                    setEditTrailerUrlInput(e.target.value);
                    if (editTrailerError) setEditTrailerError('');
                  }}
                  onFocus={(e) => {
                    e.currentTarget.select();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && editTrailerUrlInput.trim() && !isEditingTrailer) {
                      e.preventDefault();
                      void handleApplyEditTrailerUrl();
                    }
                  }}
                  disabled={isEditingTrailer}
                  className="edit-trailer-url-input input-modal-url-field !bg-black/30 !border-transparent focus:!border-white/40"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditTrailerModalOpen(false);
                    setEditTrailerError('');
                  }}
                  disabled={isEditingTrailer}
                  className="h-9 px-5 rounded-[12px] text-sm font-medium text-white/60 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleApplyEditTrailerUrl()}
                  disabled={isEditingTrailer || !editTrailerUrlInput.trim()}
                  className={`h-9 px-6 rounded-[12px] text-sm font-medium transition-all flex items-center gap-2 ${
                    isEditingTrailer || !editTrailerUrlInput.trim()
                      ? 'bg-white/10 text-white/40 cursor-not-allowed'
                      : 'bg-white/80 text-black hover:bg-white shadow-xl'
                  }`}
                >
                  {isEditingTrailer ? (
                    <>
                      <div className="w-4 h-4 border-2 border-current border-t-transparent opacity-70 rounded-full animate-spin" />
                      Applying...
                    </>
                  ) : (
                    'Apply'
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

        </div>
      </main>

      {/* Modal：从卡片打开的海报上传/编辑（全屏 fixed）；预览工具栏上传见主内容区内 scoped 面板 */}
      <AnimatePresence>
        {selectedMovie && modalMode === 'poster' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSelectedMovie(null)}
            className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center bg-black/35 p-4 backdrop-blur-md md:p-12"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              onClick={(e) => e.stopPropagation()}
              className="relative aspect-[2/3] h-[80vh] cursor-pointer overflow-hidden rounded-none bg-black shadow-[0_0_100px_rgba(255,255,255,0.1)]"
            >
              <>
                <input
                  ref={posterFileInputRef}
                  id="poster-modal-file-input"
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onClick={(e) => {
                    e.stopPropagation();
                    e.currentTarget.value = '';
                  }}
                  onChange={(e) => {
                    e.stopPropagation();
                    void handlePosterFileChange(e.target.files?.[0]);
                  }}
                />
                <img draggable={false}
                  src={pendingPosterUrl || selectedMovie.posterUrl}
                  alt={selectedMovie.title}
                  className="h-full w-full object-contain select-none"
                  referrerPolicy="no-referrer"
                />
                <div className="pointer-events-none absolute left-0 right-0 bottom-0 z-20 flex flex-col gap-3 bg-gradient-to-t from-black/85 via-black/55 to-transparent p-4">
                  {posterUploadError && (
                    <div className="pointer-events-auto self-center rounded-md border border-red-400/20 bg-red-500/15 px-3 py-2 text-[12px] font-medium text-red-200">
                      {posterUploadError}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <label
                      htmlFor="poster-modal-file-input"
                      className="pointer-events-auto inline-flex cursor-pointer items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-[12px] font-bold uppercase tracking-widest text-white/80 transition-colors hover:bg-white hover:text-black"
                    >
                      <Upload size={14} />
                      Upload Local Poster
                    </label>
                    <button
                      type="button"
                      title="从 Storage 下载已存海报并写回数据库（poster_storage_path 为准，清空外链 poster_url）"
                      disabled={isPosterApplying || isPosterSyncing}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSyncPosterFromStorage();
                      }}
                      className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-[12px] font-bold uppercase tracking-widest text-white/80 transition-colors hover:bg-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Download size={14} />
                      {isPosterSyncing ? 'Syncing…' : 'Use Storage Poster'}
                    </button>
                    {pendingPosterUrl && (
                      <>
                        <button
                          type="button"
                          disabled={isPosterApplying}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUsePoster();
                          }}
                          className="pointer-events-auto rounded-full bg-white px-5 py-2 text-[12px] font-bold uppercase tracking-widest text-black transition-colors hover:bg-white/85 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isPosterApplying ? `Applying${'.'.repeat(applyingDots)}` : 'Use Poster'}
                        </button>
                        <button
                          type="button"
                          disabled={isPosterApplying}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingPosterUrl(null);
                            setPosterUploadError('');
                          }}
                          className="pointer-events-auto rounded-full bg-white/10 px-4 py-2 text-[12px] font-bold uppercase tracking-widest text-white/60 transition-colors hover:bg-white/15 hover:text-white disabled:opacity-40"
                        >
                          Cancel
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </>

              <div className="absolute -inset-4 -z-10 bg-gradient-to-r from-white/5 via-white/10 to-white/5 blur-3xl opacity-50" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
        </div>
      </div>
      {/* 内凹半透明白描边：叠在内容上，不参与命中 */}
      {showFilmbaseInnerWindowStroke ? (
        <div
          aria-hidden
          className="filmbase-inner-window-stroke pointer-events-none absolute inset-0 rounded-[inherit] z-[500]"
          style={{ boxShadow: FILMBASE_INNER_WINDOW_STROKE_BOX_SHADOW }}
        />
      ) : null}
      </div>
      </FilmbaseWindowShellMount>
    </div>
  );
}

/**
 * Genre 图标 + 延迟提示：悬停满 0.5s 后在图标下方显示展示用名称（深色底、细边，接近顶栏控件提示）。
 *
 * @param label 已规范化的 genre 文案，如 `Sci-Fi`
 * @param iconSizePx 图标边长（px）；默认 20（列表行与网格海报 hover 一致）
 */
function PosterGenreIconWithTooltip({
  label,
  iconSizePx = 20,
  useHoverAsset = false,
}: {
  label: string;
  iconSizePx?: number;
  useHoverAsset?: boolean;
}) {
  const [tipVisible, setTipVisible] = useState(false);
  const showTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);

  const clearShowTimer = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearShowTimer(), [clearShowTimer]);

  const handleEnter = useCallback(() => {
    clearShowTimer();
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      setTipVisible(true);
    }, 500);
  }, [clearShowTimer]);

  const handleLeave = useCallback(() => {
    clearShowTimer();
    setTipVisible(false);
  }, [clearShowTimer]);

  const slug = genreLabelToIconSlug(label);

  return (
    <span
      className="relative inline-flex shrink-0 cursor-default"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <img draggable={false}
        src={`/icons/${slug}${useHoverAsset && GENRE_HOVER_ICON_SLUGS.has(slug) ? '-hover' : ''}.svg`}
        alt=""
        width={iconSizePx}
        height={iconSizePx}
        className="pointer-events-none object-contain"
        style={{ width: iconSizePx, height: iconSizePx }}
        decoding="async"
        aria-hidden
      />
      {tipVisible ? (
        <span
          className="pointer-events-none absolute left-1/2 top-full z-[60] mt-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/15 bg-zinc-950/95 px-2 py-1 text-[11px] font-medium text-white shadow-md"
          role="tooltip"
        >
          {label}
        </span>
      ) : null}
    </span>
  );
}

function RatingConfettiBurst({ onComplete, pieces }: { onComplete: () => void; pieces: number; key?: React.Key }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => setSize({ width: container.clientWidth, height: container.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 z-[25] overflow-hidden" aria-hidden data-rating-confetti>
      {size.width > 0 && size.height > 0 ? (
        <Confetti
          width={size.width}
          height={size.height}
          numberOfPieces={pieces}
          recycle={false}
          tweenDuration={80}
          gravity={0.2}
          onConfettiComplete={onComplete}
        />
      ) : null}
    </div>
  );
}

interface MovieCardProps {
  movie: Movie;
  /** 在 `filteredMovies` 中的下标，用于海报 `loading` / `fetchPriority`。 */
  posterListIndex: number;
  size: number;
  viewMode: 'grid' | 'list';
  isEditing: boolean;
  /** 编辑态点击删除图标：打开父级删除确认弹窗。 */
  onRequestDelete: () => void;
  onRatingChange: (rating: number) => void;
  onPlayTrailer: () => void;
  onShowPoster: () => void;
  /** 当前卡片/缩略图是否为正在进入 Preview 的来源。 */
  isPreviewEnterSourceActive: boolean;
  /** 全屏大图预览（列表点海报 / 网格 hover 预览热区）。 */
  onOpenPosterPreview: (
    posterSourceElement: HTMLElement | null,
    enableSourceHero: boolean,
  ) => void;
  /** 公开海报加载失败后为 true，海报槽改走外链或占位。 */
  posterSignFailed?: boolean;
  /** 片库根节点注册（网格卡片 / 列表行），用于新增后滚动定位。 */
  registerLibraryItemEl?: (el: HTMLElement | null) => void;
  key?: React.Key;
}

/** 网格卡片评分区：public 目录下 `icons/ratings` 的 SVG（muted / hover color）。 */
const RATINGS_ICON = {
  imdbMuted: '/icons/ratings/imdb-source-muted.svg',
  imdbColor: '/icons/ratings/imdb-source-color.svg',
  rtMuted: '/icons/ratings/rt-source-muted.svg',
  rtFresh: '/icons/ratings/rt-fresh-color.svg',
  rtRotten: '/icons/ratings/rt-rotten-color.svg',
  rtUnknown: '/icons/ratings/rt-unknown-color.svg',
} as const;

/**
 * 根据 RT 百分数选择彩色番茄 SVG（≤0 unknown，≥60 fresh，否则 rotten；与网格 hover 一致）。
 *
 * @param rtPercent Rotten Tomatoes 百分比（0–100）
 * @returns `public/icons/ratings` 下对应 `rt-*-color.svg` 的 URL
 */
function rottenTomatoesColorIconPath(rtPercent: number): string {
  if (rtPercent <= 0) return RATINGS_ICON.rtUnknown;
  if (rtPercent >= 60) return RATINGS_ICON.rtFresh;
  return RATINGS_ICON.rtRotten;
}

/**
 * 海报网格横向跑马灯（cast / 片名）共用线速度基准：约 547px 在 8s 内走完半条（keyframes 的 -50%），
 * 按各条 `scrollWidth` 换算 `animation-duration`，使 hover 时片名与 starring 像素速度一致。
 */
const CAST_MARQUEE_REF_WIDTH_PX = 547;
const CAST_MARQUEE_REF_DURATION_SEC = 8;

/** 列表 starring 纵移每行高度（与 `h-5` / `leading-5` 一致）。 */
const LIST_CAST_LINE_PX = 20;
/** 列表 Title 列 `padding-top`（px）：小于其他列 `pt-[66px]`，为 `text-base`/`leading-6` 片名腾高且保持 year·runtime 与 starring 第 2 行对齐。 */
const LIST_TITLE_COLUMN_PT_PX = 62;
/** 列表行固定高度（px），与列表行 `h-[172px]` 一致。 */
const LIST_VIEW_ROW_HEIGHT_PX = 172;
/** 列表 Starring hover 可见行数（与 6×`h-5` / `group-hover:h-[120px]` 一致）。 */
const LIST_STARRING_VISIBLE_LINES = 6;
/**
 * 列表 Title 列 genre 行 `top`（px）：与 Starring 展开视口第 6 行顶边对齐。
 */
const LIST_TITLE_GENRE_LINE_TOP_PX =
  (LIST_VIEW_ROW_HEIGHT_PX - LIST_STARRING_VISIBLE_LINES * LIST_CAST_LINE_PX) / 2 +
  (LIST_STARRING_VISIBLE_LINES - 1) * LIST_CAST_LINE_PX;
/**
 * 列表 Title 列内容区边距（px）：genre 行底距行底、hover Play Trailer 顶距列顶，数值对称。
 */
const LIST_TITLE_CONTENT_EDGE_INSET_PX =
  LIST_VIEW_ROW_HEIGHT_PX - LIST_TITLE_GENRE_LINE_TOP_PX - LIST_CAST_LINE_PX;
/**
 * 网格海报 hover 右上角「预览」图标与点击热区边长（px）。
 */
const GRID_POSTER_PREVIEW_HIT_PX = 24;
/**
 * 片库网格/列表海报：前若干张 `loading="eager"`，其余 `lazy`，减轻首帧解码与带宽竞争。
 */
const LIBRARY_POSTER_EAGER_COUNT = 14;
/**
 * 上述 eager 段内，前几张使用 `fetchPriority="high"`（规范上宜 ≤2～4）。
 */
const LIBRARY_POSTER_HIGH_FETCH_PRIORITY_COUNT = 2;
/** 单行平移时长（ms）。 */
const LIST_CAST_SCROLL_MOTION_MS = 420;
/** 每步之间停顿（ms），与 motion 衔接为一步总周期。 */
const LIST_CAST_SCROLL_PAUSE_MS = 180;

/**
 * 网格海报上横向 `marquee`（keyframes -50%）的单圈时长，与 cast 共用同一线速度基准。
 */
function gridStripMarqueeDurationSec(stripScrollWidth: number): number {
  if (stripScrollWidth < 4) return CAST_MARQUEE_REF_DURATION_SEC;
  const distancePx = stripScrollWidth / 2;
  const refVelocityPxPerSec = CAST_MARQUEE_REF_WIDTH_PX / CAST_MARQUEE_REF_DURATION_SEC;
  return Math.min(180, Math.max(4, distancePx / refVelocityPxPerSec));
}

/** 横向溢出判定容差（px），避免亚像素取整导致 `truncate` 可见却不触发跑马灯。 */
const OVERFLOW_MEASURE_TOLERANCE_PX = 1;

/**
 * @param el 带 `truncate` 的测量节点
 * @returns 文本是否超出可见宽度
 */
function isHorizontallyOverflowing(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + OVERFLOW_MEASURE_TOLERANCE_PX;
}

/**
 * Add Movie 建议行片名：溢出时复用 Poster View 卡片片名跑马灯（同 `marquee`
 * keyframes 与 `gridStripMarqueeDurationSec` 线速），仅高亮行（hover / 键盘）滚动。
 */
function AddMovieSuggestionTitle({ title, active }: { title: string; active: boolean }) {
  const measureRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [durationSec, setDurationSec] = useState(CAST_MARQUEE_REF_DURATION_SEC);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const measure = () => setIsOverflowing(isHorizontallyOverflowing(el));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [title]);

  useLayoutEffect(() => {
    if (!isOverflowing || !stripRef.current) return;
    setDurationSec(gridStripMarqueeDurationSec(stripRef.current.scrollWidth));
  }, [isOverflowing, title]);

  return (
    <div className="relative h-5 min-w-0 flex-1 overflow-hidden">
      <div
        ref={measureRef}
        className={`block min-w-0 w-full truncate text-sm font-medium leading-5 text-white ${
          isOverflowing && active ? 'opacity-0' : ''
        }`}
      >
        {title}
      </div>
      {isOverflowing && (
        <div
          className={`absolute inset-0 transition-opacity duration-300 ${
            active ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div
            ref={stripRef}
            className="flex w-max whitespace-nowrap text-sm font-medium leading-5 text-white transform-gpu will-change-transform [backface-visibility:hidden]"
            style={{ animation: `marquee ${durationSec}s linear infinite` }}
          >
            <span className="pr-8">{title}</span>
            <span className="pr-8">{title}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 按筛后列表顺序生成海报 `loading` / `fetchPriority`（网格与列表共用）。
 *
 * @param listIndex `filteredMovies.map` 下标，从 0 起
 */
function libraryPosterFetchProps(listIndex: number): {
  loading: 'eager' | 'lazy';
  fetchPriority: 'high' | 'low';
} {
  const useLazy = listIndex >= LIBRARY_POSTER_EAGER_COUNT;
  return {
    loading: useLazy ? 'lazy' : 'eager',
    fetchPriority: !useLazy && listIndex < LIBRARY_POSTER_HIGH_FETCH_PRIORITY_COUNT ? 'high' : 'low',
  };
}

const formatDirectorName = (name: string) => {
  const parts = name.split(' ').filter(Boolean);
  if (parts.length === 0) return '';
  
  const normalizedParts = parts.map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
  
  if (normalizedParts.length <= 2) return normalizedParts.join(' ');
  
  const first = normalizedParts[0];
  const last = normalizedParts[normalizedParts.length - 1];
  const middles = normalizedParts.slice(1, -1).map(m => `${m[0].toUpperCase()}.`).join(' ');
  
  return `${first} ${middles} ${last}`;
};

/** 元数据行分隔：` · `（两侧各一空格）。 */
const YEAR_RUNTIME_METADATA_SEP = ' \u2022 ';

/**
 * 年 · 分级（若有）· 时长；`contentRating` 空或 `N/A` 时省略分级，不重复 ` • `。
 *
 * @param movie 需 `year` / `runtime` / `contentRating`
 * @returns 如 `1971 • PG-13 • 136 min` 或 `1971 • 136 min`
 */
function formatYearRatingRuntime(movie: Pick<Movie, 'year' | 'runtime' | 'contentRating'>): string {
  const yearStr = String(movie.year);
  const rawRating = typeof movie.contentRating === 'string' ? movie.contentRating.trim() : '';
  const hasRating = rawRating.length > 0 && rawRating.toUpperCase() !== 'N/A';
  const runtimeStr = (movie.runtime ?? '').trim();
  const parts: string[] = [yearStr];
  if (hasRating) parts.push(rawRating);
  if (runtimeStr.length > 0) parts.push(runtimeStr);
  return parts.join(YEAR_RUNTIME_METADATA_SEP);
}

/**
 * 从海报 URL 路径推断格式展示标签（大写简写）；无法识别时为 `Image`。
 *
 * @param posterUrl 海报地址（可含 query）
 */
function inferPosterImageFormatLabel(posterUrl: string): string {
  const path = (posterUrl.split('?')[0].split('#')[0] ?? '').toLowerCase();
  if (path.endsWith('.jpeg') || path.endsWith('.jpg')) return 'JPG';
  if (path.endsWith('.png')) return 'PNG';
  if (path.endsWith('.webp')) return 'WEBP';
  if (path.endsWith('.gif')) return 'GIF';
  return 'Image';
}

/**
 * IMDb 分数 UI 展示：固定一位小数（整数如 `8` → `8.0`）。
 *
 * @param rating IMDb 10 分制
 * @returns 展示用字符串；非有限数字为 `"—"`
 */
function formatImdbRating(rating: number): string {
  if (!Number.isFinite(rating) || rating <= 0) return '- -';
  return rating.toFixed(1);
}

function formatRottenTomatoesPercent(rt: number): string {
  if (!Number.isFinite(rt) || rt <= 0) return '- -';
  const n = Math.round(rt);
  return `${n}%`;
}

/** 列表 starring 纵移：`tick` 使 `line` 达 `N`（`translate = -N * lineHeight`）后再 `skipTx` 回 0，与双份 DOM 无缝对齐。 */
type ListCastScrollState = { line: number; skipTx: boolean };

type ListCastScrollAction =
  | { type: 'tick'; lineCount: number }
  | { type: 'reset' }
  | { type: 'clearSkipTx' };

function listCastScrollReducer(state: ListCastScrollState, action: ListCastScrollAction): ListCastScrollState {
  switch (action.type) {
    case 'reset':
      return { line: 0, skipTx: false };
    case 'clearSkipTx':
      return state.skipTx ? { ...state, skipTx: false } : state;
    case 'tick': {
      const n = Math.max(1, action.lineCount);
      if (n <= 1) return state;
      const nextLine = state.line + 1;
      if (nextLine > n) {
        return { line: 0, skipTx: true };
      }
      return { line: nextLine, skipTx: false };
    }
    default:
      return state;
  }
}

/** 侧栏「My Rating」筛选项悬停副文案：与海报区星级 hover 行一致（全大写、`#D4AF37`、`text-[10px]`）。 */
const SIDEBAR_MY_RATING_HOVER_LABEL_UPPER: Record<number, string> = {
  0: 'UNRATED',
  1: 'AWFUL',
  2: 'BAD',
  3: 'OKAY',
  4: 'RECOMMENDED',
  5: 'EXCELLENT',
};

/**
 * Preview 侧栏年份行：日历图标来自 `public/icons/CalendarDot-hover.svg`，条目不可筛选。
 *
 * @param year 本片年份
 * @param dimmed Trailer 播放时沿用现行 inert 色
 */
function PreviewSidebarYearRow({ year, dimmed }: { year: number; dimmed: boolean }) {
  return (
    <div
      className={`flex h-9 w-full items-center rounded-md pl-3 pr-2.5 text-left text-[13px] font-medium ${
        dimmed ? 'text-white/15' : 'text-white/70'
      }`}
      aria-disabled="true"
    >
      <span className="mr-[10px] flex h-5 w-5 shrink-0 items-center justify-center">
        <img
          draggable={false}
          src="/icons/CalendarDot-hover.svg"
          alt=""
          width={20}
          height={20}
          className={`pointer-events-none h-5 w-5 ${dimmed ? 'opacity-15' : 'opacity-40'}`}
          decoding="async"
        />
      </span>
      <span>{year}</span>
    </div>
  );
}

/**
 * Preview 侧栏原位置的整数星。点同一颗星清除为 0，与海报卡片评分一致。不提供半星。
 *
 * @param value 当前 `personalRating`
 * @param disabled Trailer / 其它 inert 态不可改
 * @param onChange 走现有 `handleRatingChange`
 */
function PreviewSidebarStarRating({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (nextRating: number) => void;
}) {
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const shown = hoverRating ?? value;
  return (
    <div
      className={`flex h-9 w-full items-center gap-2 pl-[15px] pr-2.5 ${disabled ? 'opacity-[0.2]' : ''}`}
      onMouseLeave={() => setHoverRating(null)}
    >
      <div className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = shown > 0 && star <= shown;
          return (
            <button
              key={star}
              type="button"
              disabled={disabled}
              aria-label={star === 1 ? '1 star' : `${star} stars`}
              onMouseEnter={() => {
                if (!disabled) setHoverRating(star);
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (disabled) return;
                onChange(star === value ? 0 : star);
              }}
              className="cursor-pointer transition-transform duration-300 ease-out hover:scale-110 focus:outline-none disabled:cursor-default disabled:hover:scale-100"
            >
              <Star
                size={14}
                fill={filled ? '#EB9692' : 'none'}
                stroke={filled ? '#EB9692' : '#D4AF37'}
                className={filled ? undefined : shown === 0 ? 'opacity-30' : 'opacity-50'}
              />
            </button>
          );
        })}
      </div>
      <span
        className={`text-[10px] font-bold uppercase tracking-[0.1em] text-[#D4AF37] ${
          hoverRating !== null && !disabled ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {hoverRating !== null ? SIDEBAR_MY_RATING_HOVER_LABEL_UPPER[hoverRating] : '\u00a0'}
      </span>
    </div>
  );
}

/**
 * 分数是否缺失。0 与非有限值都当成拿不到，侧栏仍画出灰行。
 *
 * @param value IMDb 分数或 RT 百分比
 */
function isPreviewExternalRatingMissing(value: number): boolean {
  return !Number.isFinite(value) || value <= 0;
}

/**
 * Preview 侧栏 MY RATING 下方的一行只读评分：IMDb 与 RT 并排。
 * 彩色标与网格 hover 相同。分数文字与年份、类型条目同为 `text-white/70`。
 * 缺数据时该侧用灰标和破折号，行高仍是 `h-9`。
 * IMDb 黄黑标左缘与 Genre、日历图标左缘对齐（`pl-3`）。
 *
 * @param imdbRating 片库 IMDb 分数
 * @param rottenTomatoes 片库 RT 百分比
 * @param dimmed Trailer 播放时沿用现行 inert 色
 */
function PreviewSidebarExternalRatingsRow({
  imdbRating,
  rottenTomatoes,
  dimmed,
}: {
  imdbRating: number;
  rottenTomatoes: number;
  dimmed: boolean;
}) {
  const imdbMissing = isPreviewExternalRatingMissing(imdbRating);
  const rtMissing = isPreviewExternalRatingMissing(rottenTomatoes);
  const imdbScore = imdbMissing ? '\u2014' : formatImdbRating(imdbRating);
  const rtScore = rtMissing ? '\u2014' : formatRottenTomatoesPercent(rottenTomatoes);
  const scoreClass = (missing: boolean) =>
    `text-[13px] font-bold leading-5 tabular-nums ${
      dimmed ? 'text-white/15' : missing ? 'text-white/40' : 'text-white/70'
    }`;

  return (
    <div className="flex h-9 w-full items-center gap-3 pl-3 pr-2.5" aria-disabled="true">
      <span className="flex items-center gap-1" aria-label={`IMDb ${imdbScore}`}>
        <img
          draggable={false}
          src={imdbMissing ? RATINGS_ICON.imdbMuted : RATINGS_ICON.imdbColor}
          alt=""
          width={60}
          height={32}
          className={`pointer-events-none h-[18px] w-auto max-w-none shrink-0 object-contain ${
            dimmed ? 'opacity-15' : ''
          }`}
          decoding="async"
        />
        <span className={scoreClass(imdbMissing)}>{imdbScore}</span>
      </span>
      <span className="flex items-center gap-1" aria-label={`Rotten Tomatoes ${rtScore}`}>
        <img
          draggable={false}
          src={rtMissing ? RATINGS_ICON.rtMuted : rottenTomatoesColorIconPath(rottenTomatoes)}
          alt=""
          width={32}
          height={32}
          className={`pointer-events-none h-[18px] w-[18px] shrink-0 object-contain ${
            dimmed ? 'opacity-15' : ''
          }`}
          decoding="async"
        />
        <span className={scoreClass(rtMissing)}>{rtScore}</span>
      </span>
    </div>
  );
}

/**
 * Preview 侧栏底部黑块。16:9。按钮距底 32px，不随文案行数移动。
 * 片名和 Cast 在按钮上方的区域里垂直居中，并且水平居中。第一行过长才截断。
 * 第二行是 Cast 轮播，不再加连字符。轮播进行时贴左缘滚动，静止时居中。
 * 片名 13px 粗体；Cast 12px 粗体，颜色与类型、年份条目一致。溢出时按网格 marquee 速度横向轮播，播放中停止。
 *
 * @param title 现有片名字段；库里没有单独的 trailer 标题
 * @param cast 演职员表，连接方式与网格 ` · ` 一致
 * @param playing 正在播放时停止 Cast 轮播
 * @param disabled 播放中或预览子模式
 * @param onPlay 在同一 Preview 表面里开始播放
 */
function PreviewSidebarTrailerBlock({
  title,
  cast,
  playing,
  disabled,
  dimmed,
  onPlay,
}: {
  title: string;
  cast: string[];
  playing: boolean;
  disabled: boolean;
  dimmed: boolean;
  onPlay: () => void;
}) {
  const castLine = cast.map((name) => name.trim()).filter(Boolean).join(' · ');
  const viewportRef = useRef<HTMLParagraphElement>(null);
  const castMeasureRef = useRef<HTMLSpanElement>(null);
  const [marqueeSec, setMarqueeSec] = useState<number | null>(null);

  useEffect(() => {
    if (playing || castLine.length === 0) {
      setMarqueeSec(null);
      return;
    }
    const viewport = viewportRef.current;
    const measure = castMeasureRef.current;
    if (!viewport || !measure) return;
    const update = () => {
      const width = measure.scrollWidth;
      if (width > viewport.clientWidth + OVERFLOW_MEASURE_TOLERANCE_PX) {
        setMarqueeSec(gridStripMarqueeDurationSec(width * 2));
      } else {
        setMarqueeSec(null);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [castLine, playing]);

  const scrolling = marqueeSec != null && !playing;
  const castTone = dimmed ? 'text-white/15' : 'text-white/70';

  return (
    <div className="relative aspect-video w-full bg-black">
      <div className="absolute inset-x-4 top-0 bottom-16 flex flex-col justify-center text-center font-bold leading-snug">
        <p className={`truncate text-[13px] ${dimmed ? 'text-white/15' : 'text-[#FFFFFF]'}`} title={title}>{title}</p>
        {castLine ? (
          <p
            ref={viewportRef}
            className={`overflow-hidden text-[12px] ${scrolling ? 'text-left' : ''} ${castTone}`}
            title={castLine}
          >
            <span
              className="inline-flex whitespace-nowrap"
              style={scrolling ? { animation: `marquee ${marqueeSec}s linear infinite` } : undefined}
            >
              <span ref={castMeasureRef}>{castLine}</span>
              {scrolling ? <span aria-hidden>{castLine}</span> : null}
            </span>
          </p>
        ) : null}
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={onPlay}
        className="absolute bottom-8 left-1/2 inline-flex h-8 -translate-x-1/2 items-center rounded-full bg-white px-4 text-[12px] font-bold text-black transition-colors hover:bg-white/90 disabled:cursor-default disabled:bg-white/20 disabled:text-white/45"
      >
        Play Trailer
      </button>
    </div>
  );
}

/**
 * 嵌在 Preview overlay 里的 trailer，不另挂一层模态。
 * Edit Trailer URL 保持可点。点周围 blur 由外层 backdrop 退出播放。
 */
function PreviewSurfaceTrailer({
  movie,
  onEditUrl,
  getEmbedUrl,
  getEmbedSrc,
}: {
  movie: Movie;
  onEditUrl: () => void;
  getEmbedUrl: (url: string) => string;
  getEmbedSrc: (url: string) => string;
}) {
  const embedUrl = getEmbedUrl(movie.trailerUrl);
  const isEmbeddable = embedUrl.includes('/embed/');
  return (
    <motion.div
      key="preview-surface-trailer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={MAIN_MODAL_OVERLAY_TRANSITION}
      className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center p-4 md:p-8"
    >
      <div className="pointer-events-none flex w-full max-w-5xl flex-col items-center gap-4">
        <motion.div
          initial={{ scale: 0.9, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.9, opacity: 0, y: 20 }}
          transition={MAIN_MODAL_PANEL_TRANSITION}
          onClick={(event) => event.stopPropagation()}
          className="pointer-events-auto relative aspect-video w-full cursor-default overflow-hidden bg-black shadow-[0_0_100px_rgba(255,255,255,0.1)]"
        >
          {isEmbeddable ? (
            <iframe
              src={getEmbedSrc(movie.trailerUrl)}
              title={`${movie.title} Trailer`}
              className="h-full w-full border-none"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-900 p-8 text-center">
              <Film size={48} className="mb-4 text-white/20" />
              <h3 className="mb-2 text-xl font-bold">Trailer Not Found</h3>
              <p className="mb-6 text-white/60">{"We couldn't find a direct trailer for this film."}</p>
              {movie.trailerUrl ? (
                <a
                  href={movie.trailerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 rounded-full bg-white px-8 py-3 font-bold text-black transition-colors hover:bg-white/90"
                  onClick={(event) => event.stopPropagation()}
                >
                  Search on YouTube
                </a>
              ) : null}
            </div>
          )}
        </motion.div>
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={MAIN_MODAL_PANEL_TRANSITION}
          onClick={(event) => {
            event.stopPropagation();
            onEditUrl();
          }}
          className="pointer-events-auto group/edittrailer inline-flex h-9 cursor-pointer items-center gap-2 rounded-full bg-white/10 px-4 py-0 text-[12px] font-bold tracking-widest text-white/60 transition-colors hover:bg-white/20 hover:text-white"
          title="Edit Trailer URL"
        >
          <span className="block h-4 w-4 shrink-0">
            <img
              draggable={false}
              src="/icons/edit-trailer-url.svg"
              alt=""
              width={16}
              height={16}
              className="pointer-events-none h-4 w-4 select-none opacity-40 transition-opacity duration-150 ease-out group-hover/edittrailer:opacity-100"
              decoding="async"
              aria-hidden
            />
          </span>
          Edit Trailer URL
        </motion.button>
      </div>
    </motion.div>
  );
}

type SidebarYearTimelineConnectorState = 'normal' | 'short-before' | 'short-after' | 'hidden';

function SidebarYearTimelineFilterRow({
  label,
  count,
  active,
  hovered,
  isInert,
  connectorState,
  onClick,
  onMouseEnter,
  onMouseLeave,
}: {
  label: string;
  count: number;
  active: boolean;
  hovered: boolean;
  isInert: boolean;
  connectorState: SidebarYearTimelineConnectorState | null;
  onClick: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  return (
    <div className="relative h-9 w-[203px]">
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-y-0 left-[5px] z-0 w-[198px] rounded-md transition-opacity ${
          active
            ? 'bg-[#EB9692]/20 opacity-100'
            : hovered && !isInert
              ? 'bg-white/5 opacity-100'
              : 'bg-white/5 opacity-0'
        }`}
      />
      {connectorState ? (
        <span
          aria-hidden
          className={`pointer-events-none absolute left-[21px] top-[27px] z-0 w-0.5 transition-[height,top,opacity] duration-150 ease-out ${
            isInert ? 'bg-white/15' : 'bg-white/20'
          } ${
            connectorState === 'normal'
              ? 'h-5 opacity-100'
              : connectorState === 'short-before'
                ? 'h-[10px] opacity-100'
                : connectorState === 'short-after'
                  ? 'top-[37px] h-[10px] opacity-100'
                  : 'top-8 h-[10px] opacity-0'
          }`}
        />
      ) : null}
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        className={`relative z-10 flex h-9 w-full items-center rounded-md pl-[42px] pr-2.5 py-0 text-left text-[13px] transition-colors ${
          isInert
            ? `${active ? 'font-bold' : 'font-medium'} text-white/15`
            : active
            ? 'font-bold text-white'
            : 'font-medium text-white/70 hover:text-white'
        }`}
      >
        <span
          aria-hidden
          className={`absolute left-[18px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full transition-colors duration-150 ease-out ${
            isInert ? 'bg-white/15' : active || hovered ? 'bg-white' : 'bg-white/40'
          }`}
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </button>
    </div>
  );
}

function starRotationDeg(groupKey: string, index: number): number {
  let hash = 2166136261;
  for (const char of groupKey) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash ^= index + 1;
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  hash ^= hash >>> 16;
  return (hash >>> 0) % 45 - 22;
}

/**
 * 侧栏「My Rating」下单条筛选：默认仅星标（N 颗粉星或 Unrated 五颗描边空星）；悬停时星标不隐藏，星排与文案间距同侧栏 Genre 图标与文案（`mr-[10px]`），标签样式与海报星级 hover 一致（不改行高与背景态）。
 * 第一颗星星中心与 Year 时间线节点中心对齐；选中 count 默认对齐 Genre / Year，hover 时移至 section header chevron 轴。
 *
 * @param rating 筛选项分值 `0`…`5`（与 `selectedRatings` 一致）
 */
function SidebarMyRatingFilterRow({
  rating,
  count,
  active,
  isInert,
  onClick,
}: {
  rating: number;
  count: number;
  active: boolean;
  isInert: boolean;
  onClick: () => void;
}) {
  const aria =
    rating === 0
      ? 'Filter by unrated'
      : rating === 1
        ? 'Filter by 1 star'
        : `Filter by ${rating} stars`;
  const hoverUpper = SIDEBAR_MY_RATING_HOVER_LABEL_UPPER[rating] ?? '';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={aria}
      className={`group/sidebarrow relative flex h-9 w-full min-w-0 items-center rounded-md pl-3 pr-2.5 py-0 text-left text-[13px] transition-colors before:pointer-events-none before:absolute before:inset-y-0 before:left-[5px] before:w-[198px] before:rounded-md before:transition-opacity ${
        isInert
          ? `${active ? 'font-bold before:bg-[#EB9692]/20 before:opacity-100' : 'before:opacity-0'} text-white/15`
          : active
          ? 'font-bold text-white before:bg-[#EB9692]/20 before:opacity-100'
          : 'text-white/70 hover:text-white before:bg-white/5 before:opacity-0 hover:before:opacity-100'
      }`}
    >
      <div className="relative z-10 flex min-h-0 min-w-0 flex-1 items-center">
        <span className="ml-[4.5px] mr-[10px] flex shrink-0 items-center gap-0.5" aria-hidden>
          {rating === 0
            ? [0, 1, 2, 3, 4].map((i) => (
                <Star
                  key={i}
                  size={11}
                  fill="none"
                  stroke="#D4AF37"
                  style={{ transform: `rotate(${starRotationDeg(`sidebar-${rating}`, i)}deg)`, transformOrigin: 'center' }}
                  className={isInert ? 'opacity-15' : 'opacity-30'}
                />
              ))
            : Array.from({ length: rating }, (_, i) => (
                <Star
                  key={i}
                  size={11}
                  fill="#EB9692"
                  stroke="#EB9692"
                  style={{ transform: `rotate(${rating === 5 ? 0 : starRotationDeg(`sidebar-${rating}`, i)}deg)`, transformOrigin: 'center' }}
                  className={isInert ? 'opacity-15' : undefined}
                />
              ))}
        </span>
        <span
          className={`min-w-0 max-w-0 overflow-hidden whitespace-nowrap text-[10px] font-bold uppercase leading-none tracking-[0.1em] opacity-0 transition-[max-width,opacity] duration-150 ease-out group-hover/sidebarrow:max-w-[200px] group-hover/sidebarrow:opacity-100 ${
            isInert ? 'text-white/15' : 'text-[#D4AF37]'
          }`}
        >
          {hoverUpper}
        </span>
      </div>
    </button>
  );
}

function MovieCard({
  movie,
  posterListIndex,
  size,
  viewMode,
  isEditing,
  onRequestDelete,
  onRatingChange,
  onPlayTrailer,
  onShowPoster,
  isPreviewEnterSourceActive,
  onOpenPosterPreview,
  posterSignFailed = false,
  registerLibraryItemEl,
}: MovieCardProps) {
  const posterFetch = libraryPosterFetchProps(posterListIndex);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [confettiRun, setConfettiRun] = useState(0);
  const titleRef = useRef<HTMLDivElement>(null);
  const castRef = useRef<HTMLDivElement>(null);
  /**
   * cast 跑马灯视口：写入 `--cast-marquee-viewport`（px）供段首 spacer；子项 `padding-left: var(--cast-marquee-viewport, 100cqw)`，后者需本节点 `[container-type:inline-size]`。
   */
  const castMarqueeViewportRef = useRef<HTMLDivElement>(null);
  const castMarqueeStripRef = useRef<HTMLDivElement>(null);
  const titleMarqueeStripRef = useRef<HTMLDivElement>(null);
  const directorRef = useRef<HTMLDivElement>(null);
  const directorMarqueeStripRef = useRef<HTMLDivElement>(null);
  /** 网格 hover 叠层：年 · 分级 · 时长行溢出测量（与 cast / title 同 marquee 线速）。 */
  const yearRuntimeMetadataRef = useRef<HTMLSpanElement>(null);
  const yearRuntimeMarqueeStripRef = useRef<HTMLDivElement>(null);
  const [isTitleOverflowing, setIsTitleOverflowing] = useState(false);
  const [isCastOverflowing, setIsCastOverflowing] = useState(false);
  const [isDirectorOverflowing, setIsDirectorOverflowing] = useState(false);
  const [isYearRuntimeOverflowing, setIsYearRuntimeOverflowing] = useState(false);
  const [castMarqueeDurationSec, setCastMarqueeDurationSec] = useState(CAST_MARQUEE_REF_DURATION_SEC);
  /**
   * 指针进入网格卡片且 cast 溢出时递增；与 `movie.id` 拼成跑马灯 `key`，每次 hover 从 `translateX(0)` 重播。
   */
  const [castMarqueeRunKey, setCastMarqueeRunKey] = useState(0);
  /** 网格海报 hover 时片名跑马灯重播（与 cast 同 `key` 模式）。 */
  const [titleMarqueeRunKey, setTitleMarqueeRunKey] = useState(0);
  const [titleMarqueeDurationSec, setTitleMarqueeDurationSec] = useState(CAST_MARQUEE_REF_DURATION_SEC);
  const [directorMarqueeDurationSec, setDirectorMarqueeDurationSec] = useState(CAST_MARQUEE_REF_DURATION_SEC);
  const [yearRuntimeMarqueeDurationSec, setYearRuntimeMarqueeDurationSec] = useState(
    CAST_MARQUEE_REF_DURATION_SEC,
  );
  /** 列表行 starring 纵移：`line` 为已上移行数（0…N）；`skipTx` 为滚满一圈回到 0 时本帧关闭 transform。 */
  const [listCastScroll, dispatchListCastScroll] = useReducer(listCastScrollReducer, { line: 0, skipTx: false });
  /** 列表行 hover（与 starring `group-hover` 同步），驱动纵移定时器。 */
  const [isListStarringMarqueeHover, setIsListStarringMarqueeHover] = useState(false);
  /** 网格海报壳（aspect 框），供 hero 起点 `getBoundingClientRect`。 */
  const gridPosterShellRef = useRef<HTMLDivElement>(null);
  /** 海报或评分区 hover：展示 IMDb/RT + 星级（移向星级时不立刻收起）。 */
  const [gridRatingsExpanded, setGridRatingsExpanded] = useState(false);
  const gridRatingsHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openGridRatingsMeta = useCallback(() => {
    if (gridRatingsHoverTimerRef.current) {
      clearTimeout(gridRatingsHoverTimerRef.current);
      gridRatingsHoverTimerRef.current = null;
    }
    setGridRatingsExpanded(true);
  }, []);
  const scheduleCloseGridRatingsMeta = useCallback(() => {
    if (gridRatingsHoverTimerRef.current) clearTimeout(gridRatingsHoverTimerRef.current);
    gridRatingsHoverTimerRef.current = setTimeout(() => {
      setGridRatingsExpanded(false);
      gridRatingsHoverTimerRef.current = null;
    }, 120);
  }, []);
  /** 列表行海报壳（100×150），供 hero 起点。 */
  const listPosterShellRef = useRef<HTMLDivElement>(null);
  /** 海报位图是否已 `onLoad`（与 `isMetadataPending` 共同决定 loading 叠层）。 */
  const [posterNaturalLoaded, setPosterNaturalLoaded] = useState(true);
  /** 海报加载失败：显示占位，避免原生 broken image 图标与 alt 文案。 */
  const [posterFailed, setPosterFailed] = useState(false);
  /** 列表行 / 网格卡片根节点，供片库滚动注册与溢出 ResizeObserver。 */
  const libraryItemRootElRef = useRef<HTMLElement | null>(null);
  const setLibraryItemRootRef = useCallback(
    (el: HTMLElement | null) => {
      libraryItemRootElRef.current = el;
      registerLibraryItemEl?.(el);
    },
    [registerLibraryItemEl],
  );

  useLayoutEffect(() => {
    setPosterNaturalLoaded(movie.posterUrl.trim().length === 0);
  }, [movie.posterUrl, movie.id, movie.isMetadataPending, posterListIndex]);

  useEffect(() => {
    setPosterFailed(false);
  }, [movie.id, movie.posterUrl]);

  React.useEffect(() => {
    let overflowRafId: number | null = null;

    const checkOverflow = () => {
      if (titleRef.current) {
        setIsTitleOverflowing(isHorizontallyOverflowing(titleRef.current));
      }
      if (castRef.current) {
        setIsCastOverflowing(isHorizontallyOverflowing(castRef.current));
      }
      if (directorRef.current) {
        setIsDirectorOverflowing(isHorizontallyOverflowing(directorRef.current));
      } else {
        setIsDirectorOverflowing(false);
      }
      if (viewMode === 'grid' && yearRuntimeMetadataRef.current) {
        setIsYearRuntimeOverflowing(isHorizontallyOverflowing(yearRuntimeMetadataRef.current));
      } else {
        setIsYearRuntimeOverflowing(false);
      }
    };

    const scheduleCheckOverflow = () => {
      if (overflowRafId !== null) return;
      overflowRafId = window.requestAnimationFrame(() => {
        overflowRafId = null;
        checkOverflow();
      });
    };

    const collectOverflowObserveTargets = (): HTMLElement[] => {
      const nodes: HTMLElement[] = [];
      const pushWithParent = (el: HTMLElement | null) => {
        if (!el) return;
        nodes.push(el);
        const parent = el.parentElement;
        if (parent instanceof HTMLElement) nodes.push(parent);
      };
      pushWithParent(titleRef.current);
      pushWithParent(directorRef.current);
      const root = libraryItemRootElRef.current;
      if (root) nodes.push(root);
      return nodes;
    };

    const timer = setTimeout(checkOverflow, 50);
    window.addEventListener('resize', scheduleCheckOverflow);

    let resizeObserver: ResizeObserver | null = null;
    const observedOverflowTargets = new Set<Element>();

    const connectOverflowObservers = () => {
      if (!resizeObserver) return;
      for (const node of collectOverflowObserveTargets()) {
        if (observedOverflowTargets.has(node)) continue;
        observedOverflowTargets.add(node);
        resizeObserver.observe(node);
      }
    };

    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleCheckOverflow);
      connectOverflowObservers();
    }

    const connectRafId = window.requestAnimationFrame(() => {
      connectOverflowObservers();
      checkOverflow();
    });

    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', scheduleCheckOverflow);
      window.cancelAnimationFrame(connectRafId);
      if (overflowRafId !== null) {
        window.cancelAnimationFrame(overflowRafId);
        overflowRafId = null;
      }
      resizeObserver?.disconnect();
      observedOverflowTargets.clear();
      setHoverRating(null);
      if (gridRatingsHoverTimerRef.current) {
        clearTimeout(gridRatingsHoverTimerRef.current);
        gridRatingsHoverTimerRef.current = null;
      }
      setGridRatingsExpanded(false);
    };
  }, [
    movie.title,
    movie.cast,
    movie.director,
    movie.year,
    movie.runtime,
    movie.contentRating,
    size,
    viewMode,
    isEditing,
  ]);

  /** 将 cast 视口宽度写入 `--cast-marquee-viewport`（layout 阶段同步 + ResizeObserver），避免 React state 首帧为 0。 */
  useLayoutEffect(() => {
    if (viewMode !== 'grid' || !isCastOverflowing) return;
    const el = castMarqueeViewportRef.current;
    if (!el) return;
    const sync = () => {
      const w = el.clientWidth;
      el.style.setProperty('--cast-marquee-viewport', w > 0 ? `${w}px` : '');
    };
    sync();
    const ro = new ResizeObserver(() => sync());
    ro.observe(el);
    return () => {
      ro.disconnect();
      el.style.removeProperty('--cast-marquee-viewport');
    };
  }, [viewMode, isCastOverflowing, size, movie.cast]);

  /** 按内容宽度换算 cast 跑马灯时长，使线速度与 Matrix 基准一致。 */
  React.useEffect(() => {
    if (viewMode !== 'grid' || !isCastOverflowing) return;

    const measure = () => {
      const node = castMarqueeStripRef.current;
      if (!node) return;
      setCastMarqueeDurationSec(gridStripMarqueeDurationSec(node.scrollWidth));
    };

    const ro = new ResizeObserver(measure);
    const raf = requestAnimationFrame(() => {
      measure();
      const node = castMarqueeStripRef.current;
      if (node) ro.observe(node);
    });

    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [viewMode, isCastOverflowing, movie.cast, size, castMarqueeRunKey]);

  /** 列表行与网格 hover：导演名溢出时与片名 / starring 同 `marquee` 线速（`gridStripMarqueeDurationSec`）。 */
  React.useEffect(() => {
    if (!isDirectorOverflowing) return;

    const measure = () => {
      const node = directorMarqueeStripRef.current;
      if (!node) return;
      setDirectorMarqueeDurationSec(gridStripMarqueeDurationSec(node.scrollWidth));
    };

    const ro = new ResizeObserver(measure);
    const raf = requestAnimationFrame(() => {
      measure();
      const node = directorMarqueeStripRef.current;
      if (node) ro.observe(node);
    });

    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [viewMode, isDirectorOverflowing, movie.director, size]);

  /** 网格 hover：年·分级·时长行溢出时与 cast / 导演同 `gridStripMarqueeDurationSec` 线速。 */
  React.useEffect(() => {
    if (viewMode !== 'grid' || !isYearRuntimeOverflowing) return;

    const measure = () => {
      const node = yearRuntimeMarqueeStripRef.current;
      if (!node) return;
      setYearRuntimeMarqueeDurationSec(gridStripMarqueeDurationSec(node.scrollWidth));
    };

    const ro = new ResizeObserver(measure);
    const raf = requestAnimationFrame(() => {
      measure();
      const node = yearRuntimeMarqueeStripRef.current;
      if (node) ro.observe(node);
    });

    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [viewMode, isYearRuntimeOverflowing, movie.year, movie.runtime, movie.contentRating, size]);

  /** 片名跑马灯：网格 hover 展示；列表溢出时始终展示。均用 `gridStripMarqueeDurationSec` 与 poster 网格同线速。 */
  React.useEffect(() => {
    if ((viewMode !== 'grid' && viewMode !== 'list') || !isTitleOverflowing) return;

    const measure = () => {
      const node = titleMarqueeStripRef.current;
      if (!node) return;
      setTitleMarqueeDurationSec(gridStripMarqueeDurationSec(node.scrollWidth));
    };

    const ro = new ResizeObserver(measure);
    const raf = requestAnimationFrame(() => {
      measure();
      const node = titleMarqueeStripRef.current;
      if (node) ro.observe(node);
    });

    window.addEventListener('resize', measure);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [viewMode, isTitleOverflowing, movie.title, size]);

  const listCastScrollStepMs = LIST_CAST_SCROLL_MOTION_MS + LIST_CAST_SCROLL_PAUSE_MS;

  /** 列表行 Starring：行高 / 展开行数 / 视口高度（与 `group-hover:h-[120px]` 一致）。 */
  const lineHeightPx = LIST_CAST_LINE_PX;
  const starringVisibleLines = LIST_STARRING_VISIBLE_LINES;
  const windowHeightPx = starringVisibleLines * lineHeightPx;
  const maxVisible = 6;
  const cast = movie.cast ?? [];
  /**
   * 网格 hover cast 横向跑马灯专用文案：在首位演员名前加与其字符数等长的空格，循环接缝处留白更易读。
   * 不用于静态 `truncate` 行，仅用于 `isCastOverflowing` 时的双份 marquee。
   */
  const gridHoverCastMarqueeText =
    cast.length === 0 ? '' : `${' '.repeat(cast[0]!.length)}${cast.join(' · ')}`;
  const isRowHovered = isListStarringMarqueeHover;
  const canCarousel =
    viewMode === 'list' &&
    isRowHovered &&
    starringVisibleLines === 6 &&
    cast.length > maxVisible;
  const windowSize = Math.min(maxVisible, cast.length);
  const displayedCast = canCarousel ? [...cast, ...cast] : cast.slice(0, windowSize);
  const starringOffset = listCastScroll.line;

  React.useEffect(() => {
    if (viewMode !== 'list' || !canCarousel) return;
    const id = window.setInterval(() => {
      dispatchListCastScroll({ type: 'tick', lineCount: Math.max(1, cast.length) });
    }, listCastScrollStepMs);
    return () => window.clearInterval(id);
  }, [viewMode, canCarousel, cast.length, listCastScrollStepMs]);

  React.useLayoutEffect(() => {
    if (!listCastScroll.skipTx) return;
    dispatchListCastScroll({ type: 'clearSkipTx' });
  }, [listCastScroll.skipTx]);

  React.useEffect(() => {
    if (viewMode !== 'list') {
      setIsListStarringMarqueeHover(false);
      dispatchListCastScroll({ type: 'reset' });
    }
  }, [viewMode]);

  const ratingLabels: Record<number, string> = {
    1: 'Awful',
    2: 'Bad',
    3: 'Okay',
    4: 'Recommended',
    5: 'Excellent',
  };

  const currentRating = hoverRating !== null ? hoverRating : movie.personalRating;

  /**
   * 五星按钮行（列表与网格共用交互逻辑）。
   * 不在单颗星上 `mouseLeave` 清 `hoverRating`，避免移向邻星经间隙时标签闪烁；清理由外层 `StarRating` / `ListStarRating` 统一处理。
   */
  const PersonalStarRatingButtons = () => (
    <div className="flex items-center gap-0.5">
      {[...Array(5)].map((_, i) => (
        <button
          key={i}
          onMouseEnter={(e) => {
            e.stopPropagation();
            setHoverRating(i + 1);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const newRating = i + 1;
            const nextRating = newRating === movie.personalRating ? 0 : newRating;
            if (nextRating === 5 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
              flushSync(() => setConfettiRun((run) => run + 1));
            } else {
              setConfettiRun(0);
            }
            onRatingChange(nextRating);
          }}
          className="cursor-pointer transition-transform hover:scale-110 duration-300 ease-out focus:outline-none"
        >
          <Star 
            size={14} 
            fill={i < currentRating ? "#EB9692" : "none"} 
            stroke={i < currentRating ? "#EB9692" : "#D4AF37"}
            style={{ transform: `rotate(${currentRating === 5 ? 0 : starRotationDeg(movie.id, i)}deg)`, transformOrigin: 'center' }}
            className={`transition-transform duration-200 ease-out motion-reduce:transition-none ${i < currentRating ? "" : (currentRating === 0 ? "opacity-30" : "opacity-50")}`}
          />
        </button>
      ))}
    </div>
  );

  /**
   * hover 星级文案：单节点 `animate` 切换星级不换场，避免 `AnimatePresence` 进出造成闪烁；
   * 离开整块评分区后由外层 `mouseLeave` 将 `hoverRating` 置空，此处仅淡出。
   */
  const PersonalStarRatingHoverLabel = () => (
    <motion.span
      initial={false}
      animate={{
        opacity: hoverRating !== null ? 1 : 0,
      }}
      transition={{ duration: 0.12, ease: 'easeOut' }}
      className="inline-block text-[10px] tracking-[0.1em] whitespace-nowrap text-[#D4AF37] font-bold uppercase"
    >
      {hoverRating !== null ? ratingLabels[hoverRating] : '\u00a0'}
    </motion.span>
  );

  /**
   * 海报网格（poster / grid）内星级；改列表请改 `ListStarRating`。
   *
   * @param align 星星与文案水平对齐方式
   */
  const StarRating = ({ align = 'start' }: { align?: 'start' | 'center' }) => {
    const rowJustify = align === 'center' ? 'justify-center' : 'justify-start';
    return (
      <div 
        className={`flex flex-col ${align === 'center' ? 'items-center' : 'items-start'} gap-1`}
        onMouseLeave={(e) => {
          e.stopPropagation();
          setHoverRating(null);
        }}
      >
        {PersonalStarRatingButtons()}
        <div className={`flex h-3 w-full items-center ${rowJustify}`}>
          {PersonalStarRatingHoverLabel()}
        </div>
      </div>
    );
  };

  /**
   * 列表行专用：首行 `h-5` 与片名 `h3` 对齐；与次行用父级 `gap-0.5`（不用子项 `margin-top`）避免行间死区触发外层 `mouseLeave`。
   *
   * @param align 星星与 hover 文案的水平对齐
   */
  const ListStarRating = ({ align = 'start' }: { align?: 'start' | 'center' }) => {
    const rowJustify = align === 'center' ? 'justify-center' : 'justify-start';
    return (
      <div 
        className="flex w-full min-w-0 flex-col items-stretch gap-0.5"
        onMouseLeave={(e) => {
          e.stopPropagation();
          setHoverRating(null);
        }}
      >
        <div className={`flex h-5 w-full shrink-0 items-center gap-0.5 ${rowJustify}`}>
          {PersonalStarRatingButtons()}
        </div>
        <div className={`flex h-5 w-full min-w-0 shrink-0 items-center ${rowJustify}`}>
          {PersonalStarRatingHoverLabel()}
        </div>
      </div>
    );
  };

  const hasPosterStoragePath = Boolean(movie.posterStoragePath?.trim());
  const resolvedPosterUrl = resolvePosterDisplayUrl({
    posterUrl: movie.posterUrl,
    posterExternalUrl: movie.posterExternalUrl,
    hasStoragePath: hasPosterStoragePath,
    signFailed: posterSignFailed,
    signedImageFailed: posterFailed && isPublicStoragePosterUrl(movie.posterUrl),
  });
  const displayPosterUrl = resolvedPosterUrl;
  const posterImageFailed = posterFailed && !resolvedPosterUrl;
  const showPosterSlotLoading =
    posterFrameMode({
      posterUrl: displayPosterUrl,
      hasStoragePath: hasPosterStoragePath,
      imageFailed: posterImageFailed,
      isMetadataPending: movie.isMetadataPending,
    }) !== 'image' || !posterNaturalLoaded;

  /**
   * 公开海报加载失败时改走外链兜底；没有外链才留占位。
   */
  const handlePosterImgError = useCallback(() => {
    setPosterNaturalLoaded(true);
    setPosterFailed(true);
  }, []);

  /**
   * 列表行入场/退场不用 `opacity`：与 `border-b` 同层时易与背景色 transition 合成出分割线「白闪」，仅用横向位移。
   */
  if (viewMode === 'list') {
    return (
      <motion.div
        ref={setLibraryItemRootRef}
        initial={{ opacity: 1, x: -16 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 1, x: 16 }}
        className={`group relative hover:z-10 overflow-visible ${LIST_VIEW_TABLE_GRID_CLASS} items-stretch px-0 h-[172px] rounded-none border-b border-[rgba(41,41,41,0.5)] hover:bg-white/5 cursor-default w-full transition-[background-color] duration-200 ease-out`}
        style={{ flexDirection: 'column' }}
        onMouseEnter={() => setIsListStarringMarqueeHover(true)}
        onMouseLeave={() => {
          setIsListStarringMarqueeHover(false);
          dispatchListCastScroll({ type: 'reset' });
        }}
      >
        {confettiRun > 0 && !isEditing ? (
          <RatingConfettiBurst key={confettiRun} pieces={160} onComplete={() => setConfettiRun(0)} />
        ) : null}
        {isEditing && (
          <>
          <div className="absolute inset-y-0 left-0 z-[2] flex w-[60px] items-center justify-center pl-8">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRequestDelete();
              }}
              className="flex h-4 w-4 items-center justify-center rounded-full bg-transparent p-0 shadow-[0_2px_4px_rgba(0,0,0,0.25)] transition-all duration-200 hover:scale-[1.5] active:brightness-90"
              title="Delete film"
            >
              <img draggable={false}
                src="/icons/poster-delete.svg"
                alt=""
                width={16}
                height={16}
                className="pointer-events-none h-4 w-4 object-contain"
                decoding="async"
                aria-hidden
              />
            </button>
          </div>
          </>
        )}
        <div className="flex shrink-0 self-stretch items-center justify-center overflow-visible pl-8">
          <div
            ref={listPosterShellRef}
            title={isEditing ? undefined : 'Open details'}
            aria-label={isEditing ? undefined : 'Open film details'}
            className={`relative w-[100px] h-[150px] overflow-hidden transition-all duration-150 ease-out origin-center shadow-lg ${showPosterSlotLoading ? 'bg-[#1F1F1F]' : ''} ${isEditing ? 'cursor-default group/posteredit translate-x-[44px] rounded-[8px] group-hover:rounded-none' : 'cursor-pointer group-hover:scale-115 rounded-none'}`}
            onClick={
              isEditing
                ? undefined
                : (e) => {
                    e.stopPropagation();
                    onOpenPosterPreview(listPosterShellRef.current, true);
                  }
            }
          >
            <PosterFrame
              title={movie.title}
              posterUrl={displayPosterUrl}
              hasStoragePath={hasPosterStoragePath}
              imageFailed={posterImageFailed}
              naturalLoaded={posterNaturalLoaded}
              isMetadataPending={movie.isMetadataPending}
              imageClassName="relative z-0 h-full w-full object-cover select-none"
              loading={posterFetch.loading}
              fetchPriority={posterFetch.fetchPriority}
              onLoad={() => setPosterNaturalLoaded(true)}
              onError={handlePosterImgError}
            />
            {isEditing ? (
              <div
                className="pointer-events-none absolute inset-0 z-[15] bg-black/75 opacity-100 transition-opacity duration-300 ease-out group-hover/posteredit:opacity-0"
                aria-hidden
              />
            ) : null}
          </div>
        </div>
        
        <div className={`relative flex min-h-0 min-w-0 flex-col self-stretch pl-0 transition-[margin-left,width] duration-300 ease-out ${isEditing ? 'ml-[44px] w-[calc(100%-44px)]' : ''}`}>
          {/** Play Trailer：悬停显示于片名上方；顶距列顶与 genre 底距列底同为 `LIST_TITLE_CONTENT_EDGE_INSET_PX` */}
          <div
            className="pointer-events-none absolute left-0 right-0 z-[3] flex items-start justify-start opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100"
            style={{ top: LIST_TITLE_CONTENT_EDGE_INSET_PX }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPlayTrailer();
              }}
              className="cursor-pointer bg-white/80 hover:bg-white text-black text-[11px] font-bold px-4 py-1.5 rounded-full tracking-wide whitespace-nowrap z-10 shadow-xl transition-all active:translate-y-[2px]"
            >
              Play Trailer
            </button>
          </div>
          {/** 片名与网格 Title 同 `text-sm`/`leading-relaxed`/`tracking-tight`；`pt` 小于他列，year·runtime 仍与 starring 第 2 行对齐 */}
          <div
            className="relative flex min-h-0 flex-1 flex-col items-start justify-start text-left"
            style={{ paddingTop: LIST_TITLE_COLUMN_PT_PX }}
          >
            {/** 溢出时与网格 poster 同 `marquee` 线速，非 hover 亦滚动 */}
            <div className="relative min-h-5 min-w-0 w-full shrink-0 overflow-hidden">
              <h3
                ref={titleRef}
                className={`w-full truncate text-sm font-semibold leading-relaxed tracking-tight text-white/90 transition-colors group-hover:text-white ${
                  isTitleOverflowing ? 'opacity-0' : ''
                }`}
              >
                {movie.title}
              </h3>
              {isTitleOverflowing ? (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div
                    ref={titleMarqueeStripRef}
                    className="flex w-max whitespace-nowrap text-sm font-semibold leading-relaxed tracking-tight text-white/90 transform-gpu will-change-transform [backface-visibility:hidden] transition-colors group-hover:text-white"
                    style={{
                      animation: `marquee ${titleMarqueeDurationSec}s linear infinite`,
                    }}
                  >
                    <span className="pr-8">{movie.title}</span>
                    <span className="pr-8">{movie.title}</span>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="mt-0.5 w-full truncate text-[13px] font-medium leading-5 text-white/60">
              {formatYearRatingRuntime(movie)}
            </div>
            {/** genre：默认文字；行 hover 时换为 `-hover` 图标 20px + 与海报网格相同的延迟提示 */}
            <div
              className="pointer-events-none absolute left-0 right-0 z-[1] flex h-5 max-w-full items-center text-[13px] font-medium leading-5 text-white/60 transition-colors group-hover:text-white"
              style={{ top: LIST_TITLE_GENRE_LINE_TOP_PX }}
            >
              <span className="min-w-0 flex-1 truncate opacity-100 transition-opacity duration-150 group-hover:opacity-0">
                {movie.genre.length > 0 ? movie.genre.join(', ') : '\u00a0'}
              </span>
              <div className="pointer-events-none absolute inset-0 flex min-w-0 items-center gap-2 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100">
                {uniqueNormalizedGenreLabels(movie.genre).map((gl) => (
                  <React.Fragment key={gl}>
                    <PosterGenreIconWithTooltip label={gl} useHoverAsset />
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/** 默认与片名首行同带；hover `translateY`；溢出时与 Title 列同横向 marquee（`pr-8` 与 `gridStripMarqueeDurationSec` 与片名一致） */}
        <div className="flex min-h-0 min-w-0 flex-col self-stretch items-center justify-start pt-[66px] text-center text-[13px] leading-5 text-white/60">
          {/** `translate-y`：行高 172、片名首行字中心约 76px，导演首行 hover 下移约 10px 与 starring 对齐；`duration-0` 离开无过渡 */}
          <div className="h-5 min-w-0 w-full shrink-0 translate-y-0 transition-[transform,color] duration-0 ease-out will-change-transform group-hover:translate-y-[10px] group-hover:text-white group-hover:duration-300">
            <div className="relative h-5 min-w-0 w-full shrink-0 overflow-hidden">
              <span
                ref={directorRef}
                className={`block w-full truncate text-center text-[13px] font-medium leading-5 text-white/60 transition-colors group-hover:text-white ${
                  isDirectorOverflowing ? 'opacity-0' : ''
                }`}
              >
                {formatDirectorName(movie.director)}
              </span>
              {isDirectorOverflowing ? (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div
                    ref={directorMarqueeStripRef}
                    className="flex w-max whitespace-nowrap text-[13px] font-medium leading-5 text-white/60 transform-gpu will-change-transform [backface-visibility:hidden] transition-colors group-hover:text-white"
                    style={{
                      animation: `marquee ${directorMarqueeDurationSec}s linear infinite`,
                    }}
                  >
                    <span className="pr-8">{formatDirectorName(movie.director)}</span>
                    <span className="pr-8">{formatDirectorName(movie.director)}</span>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/** hover：`flex-1` + `justify-center` + `pt-0`，6 行视口在行高内垂直居中（Title 列已单独 `LIST_TITLE_COLUMN_PT_PX` 解耦） */}
        <div className="flex min-h-0 min-w-0 flex-col self-stretch justify-start pt-[66px] group-hover:flex-1 group-hover:justify-center group-hover:pt-0">
          <div
            className="relative mx-auto w-full min-h-[40px] max-h-[40px] overflow-hidden text-center text-[13px] leading-5 text-white/60 group-hover:h-[120px] group-hover:max-h-[120px] group-hover:text-white"
            data-list-starring-window-h={windowHeightPx}
          >
            {/** hover：展开视口高度 `windowHeightPx`（与 `group-hover:h-[120px]` 一致）；纵移 `motion` + 双份 `displayedCast` 无缝循环 */}
            <div className="absolute inset-0 z-[1] hidden overflow-hidden group-hover:block">
              <motion.div
                className="flex w-full flex-col items-center will-change-transform [backface-visibility:hidden]"
                initial={false}
                animate={{
                  y: canCarousel ? -starringOffset * lineHeightPx : 0,
                }}
                transition={
                  listCastScroll.skipTx
                    ? { duration: 0 }
                    : { duration: LIST_CAST_SCROLL_MOTION_MS / 1000, ease: [0.33, 1, 0.25, 1] }
                }
              >
                {displayedCast.map((name, idx) => (
                  <div
                    key={`${idx}-${name}`}
                    className="flex h-5 w-full shrink-0 items-center justify-center truncate text-[13px] leading-5"
                  >
                    {name}
                  </div>
                ))}
              </motion.div>
            </div>
            <div className="relative z-0 flex flex-col items-center gap-0 group-hover:hidden">
              {cast.slice(0, 2).map((actor, idx) => (
                <span key={idx} className="block h-5 w-full truncate text-center">{actor}</span>
              ))}
            </div>
          </div>
        </div>

        {/** 与导演列同结构：首行分数；次行 `mt-0.5` + `h-5` 与片名区 year/runtime 对齐；hover 显示 IMDb 彩标 */}
        <div className="flex min-h-0 min-w-0 flex-col self-stretch items-center justify-start pt-[66px] text-center text-[13px] leading-5 text-white/60 transition-colors group-hover:text-white">
          <span className="block h-5 min-w-0 w-full shrink-0 truncate text-center font-semibold tabular-nums">{formatImdbRating(movie.imdbRating)}</span>
          <div className="mt-0.5 flex h-5 w-full shrink-0 items-center justify-center">
            {/** 图标 18px 高，宽按 IMDb 60×32 等比；外层仍 `h-5` 与 year/runtime 行盒对齐 */}
            <div className="relative h-[18px] w-[calc(18px*60/32)] shrink-0 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <img draggable={false}
                src={RATINGS_ICON.imdbColor}
                alt=""
                width={60}
                height={32}
                className="pointer-events-none absolute left-1/2 top-1/2 h-[18px] w-auto max-w-none -translate-x-1/2 -translate-y-1/2 object-contain"
                decoding="async"
              />
            </div>
          </div>
        </div>

        {/** 首行 RT%；次行与 year/runtime 同距；hover 显示 fresh / rotten / unknown 彩标 */}
        <div className="flex min-h-0 min-w-0 flex-col self-stretch items-center justify-start pt-[66px] text-center text-[13px] leading-5 text-white/60 transition-colors group-hover:text-white">
          <span className="block h-5 min-w-0 w-full shrink-0 truncate text-center font-semibold tabular-nums">{formatRottenTomatoesPercent(movie.rottenTomatoes)}</span>
          <div className="mt-0.5 flex h-5 w-full shrink-0 items-center justify-center">
            <div className="relative h-[18px] w-[18px] shrink-0 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <img draggable={false}
                src={rottenTomatoesColorIconPath(movie.rottenTomatoes)}
                alt=""
                width={32}
                height={32}
                className="pointer-events-none absolute inset-0 m-auto h-[18px] w-[18px] object-contain"
                decoding="async"
              />
            </div>
          </div>
        </div>

        <div className="flex min-h-0 self-stretch items-start justify-start pr-8 pt-[66px]">
          {ListStarRating({ align: 'start' })}
        </div>
      </motion.div>
    );
  }

  const showGridTitleMarquee = gridRatingsExpanded && isTitleOverflowing;

  return (
    <motion.div
      ref={setLibraryItemRootRef}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      className="group min-w-0 w-full cursor-default"
      onMouseEnter={() => {
        if (viewMode === 'grid' && isCastOverflowing) {
          setCastMarqueeRunKey((k) => k + 1);
        }
      }}
    >
      <div
        ref={gridPosterShellRef}
        data-testid="grid-poster-shell"
        className={`peer/poster relative aspect-[2/3] overflow-hidden mb-3 shadow-2xl transition-all duration-150 ease-out origin-bottom border-none ${
          showPosterSlotLoading ? 'bg-[#1F1F1F]' : ''
        } ${
          isEditing
            ? 'group/posteredit rounded-[16px] group-hover/posteredit:rounded-none group-hover:rounded-none'
            : 'rounded-none group-hover:rounded-none'
        } ${!isEditing ? 'group-hover:scale-115' : ''}`}
        onMouseEnter={() => {
          openGridRatingsMeta();
          if (isTitleOverflowing) setTitleMarqueeRunKey((k) => k + 1);
        }}
        onMouseLeave={scheduleCloseGridRatingsMeta}
      >
        {isEditing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestDelete();
            }}
            className="absolute left-2 top-2 z-50 flex h-4 w-4 items-center justify-center rounded-full bg-transparent p-0 shadow-[0_2px_4px_rgba(0,0,0,0.25)] transition-all duration-200 hover:scale-[1.5] active:brightness-90"
            title="Delete film"
          >
            <img draggable={false}
              src="/icons/poster-delete.svg"
              alt=""
              width={16}
              height={16}
              className="pointer-events-none h-4 w-4 object-contain"
              decoding="async"
              aria-hidden
            />
          </button>
        )}
        {!isEditing ? (
          <button
            type="button"
            className="absolute inset-0 z-0 block h-full w-full cursor-default border-none bg-transparent p-0"
            onClick={(e) => {
              e.stopPropagation();
              onShowPoster();
            }}
            aria-label={`Open poster options for ${movie.title}`}
          />
        ) : null}
        <PosterFrame
          title={movie.title}
          posterUrl={displayPosterUrl}
          hasStoragePath={hasPosterStoragePath}
          imageFailed={posterImageFailed}
          naturalLoaded={posterNaturalLoaded}
          isMetadataPending={movie.isMetadataPending}
          imageClassName="pointer-events-none relative z-0 h-full w-full object-cover select-none"
          loading={posterFetch.loading}
          fetchPriority={posterFetch.fetchPriority}
          onLoad={() => setPosterNaturalLoaded(true)}
          onError={handlePosterImgError}
        />
        {isEditing ? (
          <div
            className="pointer-events-none absolute inset-0 z-[15] bg-black/75 opacity-100 transition-opacity duration-300 ease-out group-hover/posteredit:opacity-0"
            aria-hidden
          />
        ) : null}
        {/* Hover Metadata Overlay */}
        <div
          onClick={() => onOpenPosterPreview(gridPosterShellRef.current, true)}
          style={
            isPreviewEnterSourceActive
              ? { opacity: 0, pointerEvents: 'none' }
              : undefined
          }
          className={`absolute inset-0 z-20 flex flex-col justify-end bg-black/75 p-4 opacity-0 transition-opacity space-y-2 ${
            isEditing
              ? 'pointer-events-none'
              : 'pointer-events-none cursor-pointer group-hover:pointer-events-auto group-hover:opacity-100'
          }`}
        >
          <div className="min-w-0 space-y-0 text-sm tracking-tight leading-relaxed font-medium text-white/60 group-hover:text-white">
            <div className="relative min-w-0">
              {/** 导演叠在年/时长行上方；溢出时 hover 横向跑马灯，线速与 starring 同基准。 */}
              <div className="absolute bottom-full left-0 right-0 z-[2] mb-1 h-6 overflow-hidden">
                <div
                  ref={directorRef}
                  className={`block truncate text-sm font-medium leading-relaxed tracking-tight text-white/60 transition-colors group-hover:text-white ${
                    isDirectorOverflowing ? 'group-hover:opacity-0' : ''
                  }`}
                >
                  {formatDirectorName(movie.director)}
                </div>
                {isDirectorOverflowing ? (
                  <div className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    <div
                      ref={directorMarqueeStripRef}
                      className="flex h-full w-max items-center whitespace-nowrap text-sm font-medium leading-relaxed tracking-tight text-white transform-gpu will-change-transform [backface-visibility:hidden]"
                      style={{
                        animation: `marquee ${directorMarqueeDurationSec}s linear infinite`,
                      }}
                    >
                      <span className="pr-4">{formatDirectorName(movie.director)}</span>
                      <span className="pr-4">{formatDirectorName(movie.director)}</span>
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="relative h-[17px] min-w-0 overflow-hidden">
                <span
                  ref={yearRuntimeMetadataRef}
                  className={`block truncate text-[12px] font-normal leading-tight tracking-normal text-white/50 transition-colors group-hover:text-white/75 ${
                    isYearRuntimeOverflowing ? 'group-hover:opacity-0' : ''
                  }`}
                >
                  {formatYearRatingRuntime(movie)}
                </span>
                {isYearRuntimeOverflowing ? (
                  <div className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    <div
                      ref={yearRuntimeMarqueeStripRef}
                      className="flex h-full w-max items-center whitespace-nowrap text-[12px] font-normal leading-tight tracking-normal text-white/50 transform-gpu will-change-transform [backface-visibility:hidden] transition-colors group-hover:text-white/75"
                      style={{
                        animation: `marquee ${yearRuntimeMarqueeDurationSec}s linear infinite`,
                      }}
                    >
                      <span className="pr-4">{formatYearRatingRuntime(movie)}</span>
                      <span className="pr-4">{formatYearRatingRuntime(movie)}</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="mt-[8px] flex min-h-0 flex-wrap items-center gap-2">
              {uniqueNormalizedGenreLabels(movie.genre).map((label) => (
                <React.Fragment key={label}>
                  <PosterGenreIconWithTooltip label={label} useHoverAsset />
                </React.Fragment>
              ))}
            </div>
            {/** `mt-[1lh]`：合并 year/runtime 少一行后，用一行高垫回 starring 的 Y 位置 */}
            <div className="mt-[1lh] min-w-0 pt-2">
              <div
                ref={castMarqueeViewportRef}
                className="relative h-4 min-w-0 overflow-hidden [container-type:inline-size]"
              >
                <div 
                  ref={castRef}
                  className={`text-white/60 transition-colors whitespace-nowrap ${isCastOverflowing ? 'group-hover:opacity-0' : 'truncate group-hover:text-white'}`}
                >
                  {movie.cast.join(' · ')}
                </div>
                
                {isCastOverflowing && (
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                    <div
                      key={`${movie.id}-${castMarqueeRunKey}`}
                      ref={castMarqueeStripRef}
                      className="flex w-max whitespace-nowrap text-white transform-gpu will-change-transform [backface-visibility:hidden]"
                      style={{
                        animation: `marquee ${castMarqueeDurationSec}s linear infinite`,
                      }}
                    >
                      <div
                        className="flex shrink-0"
                        style={{ paddingLeft: 'var(--cast-marquee-viewport, 100cqw)' }}
                      >
                        <span className="pr-4">{gridHoverCastMarqueeText}</span>
                      </div>
                      <div
                        className="flex shrink-0"
                        style={{ paddingLeft: 'var(--cast-marquee-viewport, 100cqw)' }}
                      >
                        <span className="pr-4">{gridHoverCastMarqueeText}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          
          <button 
            onClick={(e) => {
              e.stopPropagation();
              onPlayTrailer();
            }}
            className="w-full cursor-pointer py-2.5 mt-2 rounded-full bg-white/80 hover:bg-white text-black font-bold text-[12px] tracking-widest transform translate-y-4 group-hover:translate-y-0 transition-all duration-500 shadow-xl active:translate-y-[2px]"
          >
            Play Trailer
          </button>
        </div>
        {confettiRun > 0 && !isEditing ? (
          <RatingConfettiBurst key={confettiRun} pieces={90} onComplete={() => setConfettiRun(0)} />
        ) : null}
        {!isEditing && (
          <button
            type="button"
            title="Open details"
            aria-label="Open film details"
            onClick={(e) => {
              e.stopPropagation();
              onOpenPosterPreview(gridPosterShellRef.current, true);
            }}
            style={{
              width: GRID_POSTER_PREVIEW_HIT_PX,
              height: GRID_POSTER_PREVIEW_HIT_PX,
              top: 10,
              right: 4,
            }}
            className="group/posterzoom pointer-events-auto absolute z-30 flex cursor-pointer items-center justify-center p-0 opacity-0 transition-opacity group-hover:opacity-100"
          >
            <span className="inline-flex h-6 w-6 shrink-0">
              <img draggable={false}
                src="/icons/zoom-in.svg"
                alt=""
                width={24}
                height={24}
                className="pointer-events-none h-6 w-6 -translate-x-1 object-contain opacity-80 transition-opacity group-hover/posterzoom:opacity-100 group-active/posterzoom:opacity-80"
                decoding="async"
                aria-hidden
              />
            </span>
          </button>
        )}
      </div>

      <div className="min-w-0 w-full space-y-2">
        <div className="relative min-h-5 min-w-0 w-full overflow-hidden">
          <div
            ref={titleRef}
            className={`block min-w-0 w-full truncate text-sm font-semibold leading-relaxed tracking-tight transition-colors ${
              gridRatingsExpanded ? 'text-white' : ''
            } ${showGridTitleMarquee ? 'opacity-0' : 'opacity-100'}`}
          >
            {movie.title}
          </div>

          {isTitleOverflowing ? (
            <div
              className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
                showGridTitleMarquee ? 'opacity-100' : 'opacity-0'
              }`}
            >
              <div
                key={`${movie.id}-title-marquee-${titleMarqueeRunKey}`}
                ref={titleMarqueeStripRef}
                className="flex w-max whitespace-nowrap text-sm font-semibold leading-relaxed tracking-tight text-white transform-gpu will-change-transform [backface-visibility:hidden]"
                style={{
                  animation: showGridTitleMarquee
                    ? `marquee ${titleMarqueeDurationSec}s linear infinite`
                    : 'none',
                }}
              >
                <span className="pr-8">{movie.title}</span>
                <span className="pr-8">{movie.title}</span>
              </div>
            </div>
          ) : null}
        </div>

        <div
          className="flex flex-col gap-2 text-sm tracking-wider"
          onMouseEnter={openGridRatingsMeta}
          onMouseLeave={scheduleCloseGridRatingsMeta}
        >
          <div className="relative h-5 shrink-0 font-bold">
            <span
              className={`flex h-5 items-center text-sm font-semibold leading-relaxed tracking-tight text-[#696969] transition-opacity duration-200 ${
                gridRatingsExpanded ? 'invisible opacity-0' : 'opacity-100'
              }`}
            >
              {movie.year > 0 ? String(movie.year) : '\u00a0'}
            </span>
            <div
              className={`absolute inset-0 flex items-center justify-between text-white transition-opacity duration-200 ${
                gridRatingsExpanded
                  ? 'visible opacity-100'
                  : 'pointer-events-none invisible opacity-0'
              }`}
            >
              <div className="flex items-center gap-1" aria-label={`IMDb ${formatImdbRating(movie.imdbRating)}`}>
                <img
                  draggable={false}
                  src={RATINGS_ICON.imdbColor}
                  alt=""
                  width={60}
                  height={32}
                  className="pointer-events-none h-[18px] w-auto max-w-none shrink-0 object-contain"
                  decoding="async"
                />
                <span className="text-[13px] leading-5 font-bold tabular-nums text-white">
                  {formatImdbRating(movie.imdbRating)}
                </span>
              </div>
              <div className="flex items-center gap-1" aria-label={`Rotten Tomatoes ${formatRottenTomatoesPercent(movie.rottenTomatoes)}`}>
                <img
                  draggable={false}
                  src={rottenTomatoesColorIconPath(movie.rottenTomatoes)}
                  alt=""
                  width={32}
                  height={32}
                  className="pointer-events-none h-[18px] w-[18px] shrink-0 object-contain"
                  decoding="async"
                />
                <span className="text-[13px] leading-5 font-bold tabular-nums text-white">
                  {formatRottenTomatoesPercent(movie.rottenTomatoes)}
                </span>
              </div>
            </div>
          </div>

          <div
            className={`flex items-baseline font-medium transition-opacity duration-200 ${
              gridRatingsExpanded ? 'visible opacity-100' : 'pointer-events-none invisible opacity-0'
            }`}
          >
            {StarRating({ align: 'start' })}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
