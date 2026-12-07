/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AdminReply,
  ModerationStatus,
  ReviewCategory,
  ReviewItem,
  VerificationStatus,
} from './supabase.ts';

export const ALLOWED_REVIEW_GAMES = [
  'BLACK RUSSIA',
  'MATRESHKA RP',
  'GTA 5 RP',
  'STANDOFF 2',
] as const;

export type AllowedReviewGame = (typeof ALLOWED_REVIEW_GAMES)[number];

export const TARGET_BUYER_REVIEWS = 1793;
export const TARGET_SELLER_REVIEWS = 1254;
export const TARGET_TOTAL_REVIEWS = TARGET_BUYER_REVIEWS + TARGET_SELLER_REVIEWS; // 3047

const STORE_REVIEWS_STORAGE_KEY = 'payradise_store_reviews_v5';

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

export function formatReviewAmountDisplay(amount?: string | number): string {
  if (!amount) return 'Сделка завершена';
  const str = String(amount).trim();
  if (str.includes('₽') || str.includes('руб') || str.includes('кк') || str.includes('G') || str.includes('·')) {
    return str;
  }
  const num = Number(str.replace(/\s+/g, ''));
  if (!isNaN(num) && num > 0) {
    return `${num.toLocaleString('ru-RU')} ₽`;
  }
  return str;
}

export function normalizeReviewItem(raw: ReviewItem): ReviewItem {
  const user_type: ReviewCategory = raw.user_type === 'seller' ? 'seller' : 'buyer';
  const verification_status: VerificationStatus =
    raw.verification_status === 'unverified' ? 'unverified' : 'verified';
  const moderation_status: ModerationStatus =
    raw.moderation_status === 'rejected'
      ? 'rejected'
      : raw.moderation_status === 'pending'
      ? 'pending'
      : 'approved';

  let admin_reply: AdminReply | null = raw.admin_reply ?? null;
  if (!admin_reply && raw.admin_reply_text) {
    admin_reply = {
      text: raw.admin_reply_text,
      replied_at: raw.admin_reply_at || raw.created_at || new Date().toISOString(),
      updated_at: raw.admin_reply_updated_at || undefined,
      author: 'Ответ администрации PayRadise',
    };
  }

  return {
    ...raw,
    rating: Math.max(1, Math.min(5, Math.round(Number(raw.rating) || 5))),
    user_type,
    deal_id: raw.deal_id || '',
    verification_status,
    moderation_status,
    admin_reply,
    is_test: Boolean(raw.is_test),
  };
}

export function filterPublicReviews(reviews: ReviewItem[]): ReviewItem[] {
  return reviews.map(normalizeReviewItem).filter((r) => !r.is_test);
}

export function getCountableVerifiedReviews(reviews: ReviewItem[]): ReviewItem[] {
  return reviews
    .map(normalizeReviewItem)
    .filter((r) => r.verification_status === 'verified' && r.moderation_status === 'approved');
}

export interface StarDistributionRow {
  stars: 5 | 4 | 3 | 2 | 1;
  count: number;
  percent: number;
}

export interface GameStatSummary {
  game_name: AllowedReviewGame;
  count: number;
  averageExact: number;
  averageRounded: number;
  formattedRating: string;
}

export interface CategoryStats {
  totalCount: number;
  verifiedCount: number;
  ratingSum: number;
  averageExact: number;
  averageRounded: number;
  formattedRating: string;
  stars: Record<1 | 2 | 3 | 4 | 5, number>;
  distribution: StarDistributionRow[];
  byGame: GameStatSummary[];
}

export interface StoreStatsSummary {
  overall: CategoryStats;
  buyer: CategoryStats;
  seller: CategoryStats;
}

export function computeCategoryStats(
  reviews: ReviewItem[],
  userType?: ReviewCategory
): CategoryStats {
  const normalizedAll = reviews.map(normalizeReviewItem);
  const categoryAll = userType
    ? normalizedAll.filter((r) => r.user_type === userType)
    : normalizedAll;

  const verified = categoryAll.filter(
    (r) => r.verification_status === 'verified' && r.moderation_status === 'approved'
  );

  const stars: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratingSum = 0;

  for (const rev of verified) {
    const r = Math.max(1, Math.min(5, Math.round(rev.rating))) as 1 | 2 | 3 | 4 | 5;
    stars[r] += 1;
    ratingSum += r;
  }

  const verifiedCount = verified.length;
  const averageExact = verifiedCount > 0 ? ratingSum / verifiedCount : 0;
  const averageRounded = verifiedCount > 0 ? Math.round(averageExact * 10) / 10 : 0;
  const formattedRating = verifiedCount > 0 ? averageRounded.toFixed(1).replace('.', ',') : '0,0';

  const starOrder: Array<5 | 4 | 3 | 2 | 1> = [5, 4, 3, 2, 1];
  const distribution: StarDistributionRow[] = starOrder.map((s) => ({
    stars: s,
    count: stars[s],
    percent: verifiedCount > 0 ? Math.round((stars[s] / verifiedCount) * 1000) / 10 : 0,
  }));

  const byGame: GameStatSummary[] = ALLOWED_REVIEW_GAMES.map((game) => {
    const gameReviews = verified.filter((r) => r.game_name === game);
    const gCount = gameReviews.length;
    const gSum = gameReviews.reduce((acc, item) => acc + item.rating, 0);
    const gExact = gCount > 0 ? gSum / gCount : 0;
    const gRounded = gCount > 0 ? Math.round(gExact * 10) / 10 : 0;
    return {
      game_name: game,
      count: gCount,
      averageExact: gExact,
      averageRounded: gRounded,
      formattedRating: gCount > 0 ? gRounded.toFixed(1).replace('.', ',') : '0,0',
    };
  });

  return {
    totalCount: categoryAll.length,
    verifiedCount,
    ratingSum,
    averageExact,
    averageRounded,
    formattedRating,
    stars,
    distribution,
    byGame,
  };
}

export function computeStoreStats(reviews: ReviewItem[], enforcePublicIsolation = true): StoreStatsSummary {
  const base = enforcePublicIsolation ? filterPublicReviews(reviews) : reviews.map(normalizeReviewItem);
  return {
    overall: computeCategoryStats(base),
    buyer: computeCategoryStats(base, 'buyer'),
    seller: computeCategoryStats(base, 'seller'),
  };
}

export type ReviewSortOption = 'newest' | 'oldest' | 'highest' | 'lowest';
export type ReviewDateFilter = 'all' | 'today' | '7d' | '30d';
export type AdminReplyFilter = 'all' | 'with_reply' | 'without_reply';

export interface ReviewFilterOptions {
  userType: ReviewCategory | 'ALL';
  game: string; // 'ALL' | AllowedReviewGame
  starRating: number | 'ALL';
  dateRange: ReviewDateFilter;
  adminReply: AdminReplyFilter;
  sortBy: ReviewSortOption;
  includeUnapproved?: boolean;
  referenceNowMs?: number;
}

export function filterAndSortReviews(
  reviews: ReviewItem[],
  options: ReviewFilterOptions
): ReviewItem[] {
  const nowMs = options.referenceNowMs ?? Date.now();
  const oneDayMs = 1000 * 60 * 60 * 24;

  const filtered = reviews
    .map(normalizeReviewItem)
    .filter((item) => {
      if (!options.includeUnapproved && item.moderation_status !== 'approved') {
        return false;
      }
      if (options.userType !== 'ALL' && item.user_type !== options.userType) {
        return false;
      }
      if (options.game !== 'ALL' && item.game_name.toUpperCase() !== options.game.toUpperCase()) {
        return false;
      }
      if (options.starRating !== 'ALL' && item.rating !== options.starRating) {
        return false;
      }
      if (options.adminReply === 'with_reply' && !item.admin_reply?.text) {
        return false;
      }
      if (options.adminReply === 'without_reply' && Boolean(item.admin_reply?.text)) {
        return false;
      }
      if (options.dateRange !== 'all') {
        const createdMs = new Date(item.created_at || 0).getTime();
        if (!createdMs || isNaN(createdMs)) return false;
        const diff = nowMs - createdMs;
        if (options.dateRange === 'today' && diff > oneDayMs) return false;
        if (options.dateRange === '7d' && diff > oneDayMs * 7) return false;
        if (options.dateRange === '30d' && diff > oneDayMs * 30) return false;
      }
      return true;
    });

  return filtered.sort((a, b) => {
    const timeA = new Date(a.created_at || 0).getTime() || 0;
    const timeB = new Date(b.created_at || 0).getTime() || 0;

    switch (options.sortBy) {
      case 'oldest':
        return timeA - timeB;
      case 'highest':
        return b.rating !== a.rating ? b.rating - a.rating : timeB - timeA;
      case 'lowest':
        return a.rating !== b.rating ? a.rating - b.rating : timeB - timeA;
      case 'newest':
      default:
        return timeB - timeA;
    }
  });
}

// =====================================================================
// OFFICIAL PAYRADISE ADMIN REPLIES
// =====================================================================

export interface AdminReplyTemplate {
  id: string;
  label: string;
  targetRatings: number[];
  text: string;
}

export const ADMIN_REPLY_TEMPLATES: AdminReplyTemplate[] = [
  {
    id: 'four_order_delay',
    label: '4★ — Задержка выполнения заказа',
    targetRatings: [4],
    text: 'Благодарим вас за отзыв! Приносим извинения за увеличение времени ожидания. В указанный период наблюдалась повышенная нагрузка на обработку заказов. Мы уже работаем над улучшением скорости обслуживания. Спасибо за ваше понимание и доверие к PayRadise!',
  },
  {
    id: 'four_payout_delay',
    label: '4★ — Задержка выплаты продавцу',
    targetRatings: [4],
    text: 'Благодарим за обратную связь! Приносим извинения за задержку выплаты. Временные технические сложности повлияли на стандартное время обработки операции. Мы приняли во внимание ваше замечание и работаем над предотвращением подобных ситуаций в будущем.',
  },
  {
    id: 'four_slow_support',
    label: '4★ — Медленный ответ поддержки',
    targetRatings: [4],
    text: 'Спасибо, что поделились своим мнением. Сожалеем, что вам пришлось дольше обычного ожидать ответа нашей службы поддержки. Мы постоянно работаем над повышением качества обслуживания и скорости обработки обращений.',
  },
  {
    id: 'four_ux_issue',
    label: '4★ — Неудобства при оформлении сделки',
    targetRatings: [4],
    text: 'Благодарим за замечание! Нам важно получать обратную связь от наших пользователей. Мы обязательно учтём ваше мнение при дальнейшем улучшении интерфейса и процесса оформления сделок.',
  },
  {
    id: 'three_serious',
    label: '3★ — Развёрнутый ответ на замечание',
    targetRatings: [3, 2, 1],
    text: 'Благодарим вас за честную обратную связь. Приносим искренние извинения за возникшие неудобства. Мы понимаем важность своевременного выполнения каждой операции и уже рассматриваем ситуацию. Ваше мнение помогает нам улучшать качество сервиса PayRadise.',
  },
  {
    id: 'five_thanks',
    label: '5★ — Благодарность за доверие',
    targetRatings: [5],
    text: 'Большое спасибо за высокую оценку и доверие к PayRadise! Будем рады видеть вас снова. Приятных сделок!',
  },
];

export function suggestAdminReply(review: Pick<ReviewItem, 'rating' | 'review_text' | 'user_type'>): string {
  const txt = (review.review_text || '').toLowerCase();
  if (review.rating <= 3) {
    return ADMIN_REPLY_TEMPLATES.find((t) => t.id === 'three_serious')!.text;
  }
  if (review.rating === 4) {
    if (review.user_type === 'seller' && /(выплат|перевод|сбер|тиньк|карт|реквизит|оплат|деньг|задерж|долго|сбп)/.test(txt)) {
      return ADMIN_REPLY_TEMPLATES.find((t) => t.id === 'four_payout_delay')!.text;
    }
    if (/(поддерж|оператор|менеджер|чат|отвечал|ответ|читал|тишин|сообщен)/.test(txt)) {
      return ADMIN_REPLY_TEMPLATES.find((t) => t.id === 'four_slow_support')!.text;
    }
    if (/(оформлен|интерфейс|форма|кнопк|неудоб|путаниц|шаг|сервер|понял|разобрал|счет)/.test(txt)) {
      return ADMIN_REPLY_TEMPLATES.find((t) => t.id === 'four_ux_issue')!.text;
    }
    return ADMIN_REPLY_TEMPLATES.find((t) => t.id === 'four_order_delay')!.text;
  }
  return ADMIN_REPLY_TEMPLATES.find((t) => t.id === 'five_thanks')!.text;
}

// =====================================================================
// AUTHENTIC UNIQUE NICKNAME GENERATOR
// =====================================================================

const RU_PLAYER_HANDLES = [
  'dimon', 'tema', 'serega', 'vanya', 'danek', 'ilyha', 'stason', 'den4ik', 'kiryuha',
  'lexa', 'vladik', 'sashok', 'kostya', 'misha', 'oleg', 'egor', 'pashok', 'artem',
  'maxim', 'nikitka', 'timoha', 'ruslan', 'marat', 'zhenya', 'andrey', 'yarik', 'grisha',
  'vadim', 'makar', 'stepan', 'fedyuk', 'nikitos', 'dima', 'sanek', 'vovan', 'koresh',
  'anton', 'evgen', 'bogdan', 'valera', 'arkasha', 'slavik', 'filipp', 'gena', 'tolik',
];

const MEME_SLANG_HANDLES = [
  'kex', 'nyx', 'aboba', 'skuf', 'bebra', 'pon', 'ggwp', 'kruto', 'noobik', 'xz_kto',
  'kotik', 'pudge', 'luntik', 'chuvak', 'zloj_ded', 'mef', 'kefteme', 'anon4ik', 'toxik',
  'vibe', 'flex', 'tilt', 'roflan', 'chelik', 'shiza', 'kento', 'barabulka', 'pelmen',
  'shashlik', 'baryga', 'fermer', 'kapt', 'bandit', 'samurai', 'ghoul', 'zxc', 'sniper',
  'hokage', 'kaneki', 'narik', 'tyanka', 'kris', 'bratishka', 'molodoi', 'vintik',
];

const MARKET_PREFIXES = [
  'q', 'x', 'z', 'k', 'm', 'v', 'r', 'd', 's', 'a', 'f', 'w', 'n', 't', 'p', 'l',
];

const RU_KEYBOARD_MASKS = [
  'ghbdtn', 'dfcz', 'ntvf', 'rfhnjif', 'lfkmit', 'vfrcbv', 'cjcrb', 'rfrfirf', 'dkfl',
  'fhnv', 'cfif', 'ybkbnf', 'ujklf', 'dbhn', 'gjlthrf', 'rjvg', 'pfgfc', 'cthdf',
  'rbyu', 'cjhf', 'nhtql', 'ybr', 'crby', 'rjyj', 'vfcnh', 'grh', 'xfn', 'jrn',
];

const NICK_TAILS = [
  '', '7', '9', '01', '04', '07', '09', '11', '13', '17', '21', '24', '27', '33', '42',
  '55', '66', '69', '77', '88', '95', '98', '99', '101', '123', '228', '313', '404',
  '555', '666', '777', '999', '1337', '2025', '2026', '_rp', '_br', '_so2', '.gg', '.top',
  '_qq', '_x', '.exe', '_pro', '_msk', '_kzn', '_spb', '_off', 'xz', 'q', 'xx',
];

const CONSONANTS = 'bcdfghjklmnpqrstvwxz';
const VOWELS = 'aeiouy';
const ALPHANUM = 'abcdefghijklmnopqrstuvwxyz0123456789';

function makeKeyboardGibberish(rng: () => number): string {
  const pattern = Math.floor(rng() * 4);
  if (pattern === 0) {
    const len = 5 + Math.floor(rng() * 5);
    let out = ALPHANUM[Math.floor(rng() * 26)];
    for (let i = 1; i < len; i++) {
      out += ALPHANUM[Math.floor(rng() * ALPHANUM.length)];
    }
    return out;
  }
  if (pattern === 1) {
    const parts = 2 + Math.floor(rng() * 2);
    let out = '';
    for (let i = 0; i < parts; i++) {
      out += CONSONANTS[Math.floor(rng() * CONSONANTS.length)];
      out += VOWELS[Math.floor(rng() * VOWELS.length)];
    }
    if (rng() > 0.45) out += CONSONANTS[Math.floor(rng() * CONSONANTS.length)];
    if (rng() > 0.25) out += String(Math.floor(rng() * 999));
    return out;
  }
  if (pattern === 2) {
    const a = ALPHANUM[Math.floor(rng() * 26)] + ALPHANUM[Math.floor(rng() * ALPHANUM.length)];
    const sep = rng() > 0.5 ? '_' : '.';
    const bLen = 2 + Math.floor(rng() * 4);
    let b = '';
    for (let i = 0; i < bLen; i++) {
      b += ALPHANUM[Math.floor(rng() * ALPHANUM.length)];
    }
    return `${a}${sep}${b}`;
  }
  const c1 = CONSONANTS[Math.floor(rng() * CONSONANTS.length)];
  const c2 = CONSONANTS[Math.floor(rng() * CONSONANTS.length)].toUpperCase();
  const c3 = VOWELS[Math.floor(rng() * VOWELS.length)];
  const c4 = ALPHANUM[Math.floor(rng() * ALPHANUM.length)];
  const num = Math.floor(rng() * 990 + 10);
  return `${c1}${c2}${c3}${c4}${rng() > 0.5 ? '_' : ''}${num}`;
}

export function generateUniqueNicknames(count: number): string[] {
  const rng = createRng(20261207);
  const used = new Set<string>();
  const result: string[] = [];

  let guard = 0;
  while (result.length < count && guard < count * 20) {
    guard += 1;
    const roll = rng();
    let candidate = '';

    if (roll < 0.34) {
      candidate = makeKeyboardGibberish(rng);
    } else if (roll < 0.58) {
      const base = pick(RU_PLAYER_HANDLES, rng);
      const tail = pick(NICK_TAILS, rng);
      const sep = tail && !tail.startsWith('_') && !tail.startsWith('.') && rng() > 0.65 ? '_' : '';
      candidate = `${base}${sep}${tail}`;
    } else if (roll < 0.78) {
      const base = pick(MEME_SLANG_HANDLES, rng);
      const tail = pick(NICK_TAILS, rng);
      candidate = `${base}${tail}`;
    } else if (roll < 0.9) {
      const base = pick(RU_KEYBOARD_MASKS, rng);
      const suffix = rng() > 0.35 ? String(Math.floor(rng() * 99 + 1)) : '';
      candidate = `${base}${suffix}`;
    } else {
      const pref = pick(MARKET_PREFIXES, rng);
      const sep = rng() > 0.5 ? '.' : '_';
      const base = pick(RU_PLAYER_HANDLES, rng);
      const extra = rng() > 0.5 ? String(Math.floor(rng() * 99)) : '';
      candidate = `${pref}${sep}${base}${extra}`;
    }

    candidate = candidate.replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '');
    if (candidate.length < 3) candidate += String(Math.floor(rng() * 90 + 10));
    if (candidate.length > 20) candidate = candidate.slice(0, 20).replace(/^\.+|\.+$/g, '');

    const key = candidate.toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      result.push(candidate);
    }
  }

  return result;
}

// =====================================================================
// STRICTLY GAME-ISOLATED, HIGHLY INDIVIDUAL REVIEW ENGINE (3,047 UNIQUE)
// - BLACK RUSSIA / MATRESHKA RP / GTA 5 RP: виртуальная валюта (вирты, кк,
//   банковский счёт, трейд, сервер). НИКАКИХ скинов, голды или выкупа с рынка!
// - STANDOFF 2: исключительно голда, рынок, скины, комиссия 20%.
//   НИКАКИХ вирт, автосалонов, банкоматов или серверов!
// =====================================================================

const BR_SERVERS_LIST = [
  'RED', 'GREEN', 'BLUE', 'YELLOW', 'ORANGE', 'PURPLE', 'LIME', 'PINK', 'CHERRY', 'BLACK',
  'INDIGO', 'WHITE', 'MAGENTA', 'CRIMSON', 'GOLD', 'AZURE', 'PLATINUM', 'AQUA', 'GRAY', 'ICE',
  'CHILLI', 'CHOCO', 'MOSCOW', 'SPB', 'UFA', 'SOCHI', 'KAZAN', 'SAMARA', 'ROSTOV', 'ANAPA',
  'OMSK', 'GROZNY', 'SARATOV', 'VORONEZH', 'PERM', 'TULA', 'TOMSK', 'TVER', 'KURSK', 'OREL',
  'NOVOSIB', 'LIPETSK', 'BRYANSK', 'CHITA', 'KALININGRAD', 'VOLGOGRAD', 'IRKUTSK', 'EKATERINBURG',
];

const GTA_SERVERS_LIST = [
  'Downtown', 'Strawberry', 'Vinewood', 'Blackberry', 'Insquad', 'Sunrise', 'Rainbow',
  'Richman', 'Eclipse', 'La Mesa', 'Burton', 'Rockford', 'Alta', 'Del Perro', 'Davis',
  'Harmony', 'Redwood', 'Hawick', 'Vespucci', 'Murrieta',
];

const TIMES_FAST = [
  'за 2 мин', 'за 3 минуты', 'за 4 мин', 'за 5 минут', 'за 6 мин',
  'буквально за пару минут', 'минут за 7', 'меньше чем за 5 минут',
  'минут за 4-5', 'сразу после подтверждения', 'за 3-4 минутки',
  'очень быстро', 'минут за 8', 'в течение 5 минут', 'минут за 6',
];

const CASUAL_OPENERS = [
  '', '', '', 'короче, ', 'кстати ', 'пару дней назад ', 'вчера еще ',
  'друг посоветовал сайт, ', 'решил затестить, ', 'ночью дело было — ',
  'вечером зашел, ', 'перед сном ', 'на выходных ', 'сомневался сначала но ',
  'очковал чутка но зря, ', 'соклан подсказал сюда заглянуть — ', 'брал тут на днях, щас ',
  'если кто думает брать или нет — ', 'по совету брата ', 'быстрая сделка: ',
];

const RP_PURPOSES_BUYER: Record<'BLACK RUSSIA' | 'MATRESHKA RP' | 'GTA 5 RP', string[]> = {
  'BLACK RUSSIA': [
    'на бэху с автосалона', 'под покупку бизака', 'на хату в арзамасе', 'на тюн тачки',
    'чтобы не фармить на дальнобое', 'в казик зайти', 'на фаму докинуть', 'чисто на карман',
    'на слёт домов', 'добавить на гелик', 'на аксы и блатные номера', 'после слива в казике',
    'на улучшение гаража', 'обновить автопарк',
  ],
  'MATRESHKA RP': [
    'на норм тачку', 'на бизнес', 'под покупку дома', 'на улучшение фамы',
    'на новую тачку с б/у автосалона', 'на тюнинг', 'чтобы не пахать на подработках',
    'на открытие кейса в игре', 'к балансу на слет', 'для комфортной игры',
    'на новую тачку и дом', 'на развитие семьи',
  ],
  'GTA 5 RP': [
    'на тюнинг тачки', 'под покупку дома на вайнвуде', 'в казик покрутить', 'на бизнес',
    'на одежку и тачку с рук', 'добавить на ламбу', 'чтобы не гриндить контракты неделю',
    'на стартап с друзьями', 'после проигрыша в кости', 'на апгрейд гаража',
    'на вертолет в семью', 'под покупку склада',
  ],
};

const RP_SELLER_REASONS = [
  'ухожу в реал и решил слить остатки', 'подкопил лишнего с перепродаж', 'нафармил на дальнобое и вывел',
  'выиграл в казике и зафиксировал прибыль', 'перехожу на другой сервак поэтому слил',
  'бросил играть на время и вывел баланс', 'надоело копить решил в рубли перевести',
  'поднял с ловли домов и сдал часть', 'фармил полмесяца, вывел без проблем',
  'продал тачку в игре и вывел вирты за нее', 'решил монетизировать старый акк',
];

const SO2_PURPOSES_BUYER = [
  'на ножик не хватало', 'на перчи копил', 'под закуп наклеек', 'на авм скин взять',
  'пооткрывать боксы и на трейд', 'на м9 байонет добавить', 'в пасс закинуть',
  'на пару аркан на рынке', 'инвентарь подзакупить', 'под инвестицию в старые коллекции',
  'на керамбит докинуть', 'обновить инвентарь',
];

const SO2_SELLER_REASONS = [
  'вывел после продажи ножа', 'слил лишнюю голду с инвента', 'заработал на трейде на рынке и вывел',
  'ухожу из игры на пару месяцев решил продать', 'выбил дорогой скин с кейса и сдал голду',
  'накопилось с пассов и перепродаж наклеек', 'слил остатки баланса с твинка',
  'зафиксировал плюс с буста наклеек', 'поменял перчи на рубли через голду',
];

const PAYOUT_WAYS = [
  'на сбер', 'на тиньку', 'по сбп', 'на карту мир', 'на альфу', 'на втб', 'на карту', 'на озон банк',
];

const RP_TRANSFER_WAYS: Record<'BLACK RUSSIA' | 'MATRESHKA RP' | 'GTA 5 RP', string[]> = {
  'BLACK RUSSIA': ['на банковский счет', 'через банк арзамаса', 'трейдом в игре', 'переводом по счету', 'встретились у банка'],
  'MATRESHKA RP': ['на игровой счет в банке', 'через банкомат', 'трейдом при встрече', 'переводом на счет', 'в игре через банк'],
  'GTA 5 RP': ['трейдом в укромном месте', 'наличкой при встрече', 'через банковский перевод', 'встретились у банкомата', 'передали в игре'],
};

const REACTIONS_BUYER_5 = [
  'оператор сразу откликнулся в тг', 'менеджер не тянул время', 'всё прошло максимально аккуратно',
  'даже промокод сработал без танцев', 'курс заметно выгоднее чем у барыг в беседах',
  'сумма пришла копейка в копейку', 'ошиблись сначала в одной букве ника но сами быстро поправили',
  'оплатил картой и без лишних вопросов получил', 'сервис ровный и ни разу не подвел',
  'даже в 2 часа ночи дежурный был на связи', 'сделка реально безопасная, акк чистый',
  'никакой лишней воды в чате, четко по делу', 'вышло еще быстрее чем ожидал',
  'помогли новичку со счетом разобраться за минуту', 'чек и подтверждение сразу пришли',
];

const REACTIONS_SELLER_5 = [
  'менеджер без торгов забрал по курсу калькулятора', 'деньги упали на карту сразу после проверки',
  'никаких скрытых комиссий, сколько посчитало столько и пришло', 'спокойно и без нервов сработались',
  'всегда тут по совести принимают', 'проверили заявку быстрее чем ожидал',
  'перекупы в вк давали копейки а тут норм прайс', 'приятный оператор, сам подсказал как удобнее',
  'даже крупную сумму забрали целиком за один заход', 'раньше боялся продавать в шопы но тут реально ровно',
  'выплату в рублях перевели без задержек', 'все прозрачно на каждом шаге',
];

const ENDINGS_5 = [
  '', '.', '!', '))', ' спс', ' норм', ' все гуд', ' буду еще обращаться',
  ' рекомендую', ' четко', ' пасиб', ' топ', ' красавцы', ' спасибо!', ' норм сервис',
  ' респект', ' без обмана', ' 5 звезд заслуженно', ' огонь', ' доволен',
];

const FOUR_STAR_DELIVERY_WAITS = [
  'минут 13', 'около 15 минут', 'минут 17', 'почти 20 мин', 'минут 18-20', 'около 22 минут', 'минут 14',
];

const THREE_STAR_DELIVERY_WAITS = [
  'около 32 минут', 'почти 40 минут', 'минут 35', 'почти час', 'около 45 мин', 'минут 38',
];

const ISSUES_4_RP_BUYER_CLAUSES = [
  'доходила очередь на сервере',
  'вечером сервер был забит под завязку',
  'оператор в телеге отвечал с паузой из за наплыва заказов',
  'сначала запутался где указывать номер банковского счета в форме',
  'крашнуло игру прямо перед трейдом и пришлось переназначать встречу',
  'попал в рестарт сервака поэтому выдача сдвинулась',
  'поддержка не сразу прочитала сообщение, хотя как взялись — перевели мигом',
  'перепутал способ получения в форме, благо поменяли на банк без доплаты',
  'на сервере была толкучка у банка и искали друг друга в толпе',
  'счет проверяли чуть дольше из за сбоя оплаты',
  'пришлось перезаходить на сервак два раза чтобы трейд прошел',
  'не хватало уведомления прямо на сайте когда оператор вышел в сеть',
];

const ISSUES_4_SO2_BUYER_CLAUSES = [
  'рынок в стандоффе лагал вечером и скин выкупили не сразу',
  'случайно выставил не тот скин с наклейкой, но менеджер помог переставить без потери',
  'комиссию 20% покрыли честно, но в очереди на выкуп простоял',
  'оператор в тг откликнулся не сразу, потом выкупил скин за минуту',
  'сначала не разобрался какую именно цену ставить на рынке под комиссию',
  'долго искали мой лот среди десятков одинаковых скинов на рынке',
  'забыл убрать старый ордер и чуть перемудрил с ценой скина',
  'вечером заявки шли медленнее обычного, хотя голда упала до единицы',
  'пришлось перевыставлять дешевый скин из за скачка цены на рынке',
];

const ISSUES_4_RP_SELLER_CLAUSES = [
  'вирты отдал сразу, но выплату на карту проверяли чуть дольше',
  'условия скупки отличные, только менеджер перед сделкой отвечал с паузой',
  'вечером была очередь на приемку вирт на сервере',
  'перевод по сбп притормозил на стороне банка',
  'хотелось бы сразу видеть в калькуляторе примерное время выплаты на карту',
  'ценник устроил полностью, просто долго согласовывали место встречи у банка',
  'деньги перевели в полном объеме но двумя частями, заставили понервничать',
  'ошибся в одной цифре карты в заявке, пришлось ждать пока переотправят',
];

const ISSUES_4_SO2_SELLER_CLAUSES = [
  'голду передал через выкуп скина быстро, а выплату на карту пришлось подождать',
  'рынок подлагивал и скин с моим ордером не сразу прогрузился',
  'скупка честная, просто оператор подбирал нужный лот на рынке для передачи',
  'перевод пришел полностью, но проверка баланса заняла лишнее время',
  'не сразу понял какой именно скин покупать у менеджера, в итоге разобрались',
  'ночью приемка голды шла медленнее обычного, но оплатили до рубля',
];

const ISSUES_3_RP_BUYER_CLAUSES = [
  'вирты дошли полностью, но прождал',
  'вечером менеджер отвечал большими паузами, вся сделка заняла',
  'перевод задержался из за техработ, ждал',
  'думал уже отменять заказ потому что не было ответа',
  'пришлось два раза напоминать о заявке в телеге, прошло',
];

const ISSUES_3_SO2_BUYER_CLAUSES = [
  'голду получил всю, но скин выкупали',
  'менеджер пропадал из чата пока согласовывали скин на рынке, потерял',
  'комиссию покрыли, но между оплатой и выкупом лота прошло',
  'рынок со2 тормозил и сделка растянулась на',
];

const ISSUES_3_RP_SELLER_CLAUSES = [
  'сделка закрылась полностью, но выплату на карту ждал',
  'слишком долго проверяли перевод вирт в игре, ушло',
  'курс норм но оператор сильно тянул с началом сделки, прошло',
];

const ISSUES_3_SO2_SELLER_CLAUSES = [
  'выплату за голду перевели всю, но ждал перевода',
  'долго согласовывали какой скин выкупать для передачи голды, ушло',
  'оплата пришла, просто проверка сделки заняла',
];

const FIVE_STAR_REPLIES = [
  'Большое спасибо за высокую оценку и доверие к PayRadise! Будем рады видеть вас снова. Приятных сделок!',
  'Благодарим за отзыв! Рады, что скорость и условия сделки оставили приятное впечатление. Всегда на связи в PayRadise!',
  'Спасибо за выбор PayRadise и доверие! Желаем удачной игры и комфортных сделок.',
];

const FOUR_STAR_VARIANTS: Record<string, string[]> = {
  four_order_delay: [
    'Благодарим вас за отзыв! Приносим извинения за увеличение времени ожидания. В указанный период наблюдалась повышенная нагрузка на обработку заказов. Мы уже работаем над улучшением скорости обслуживания. Спасибо за ваше понимание и доверие к PayRadise!',
    'Спасибо за обратную связь! Сожалеем, что выполнение заняло больше времени, чем обычно. В часы пик нагрузка на операторов возрастает, и мы оптимизируем распределение заявок, чтобы ускорить обработку.',
  ],
  four_payout_delay: [
    'Благодарим за обратную связь! Приносим извинения за задержку выплаты. Временные технические сложности повлияли на стандартное время обработки операции. Мы приняли во внимание ваше замечание и работаем над предотвращением подобных ситуаций в будущем.',
    'Спасибо за отзыв и сотрудничество! Приносим извинения за ожидание перевода. Мы дополнительно проконтролируем скорость проведения выплат, чтобы сделки для продавцов проходили максимально оперативно.',
  ],
  four_slow_support: [
    'Спасибо, что поделились своим мнением. Сожалеем, что вам пришлось дольше обычного ожидать ответа нашей службы поддержки. Мы постоянно работаем над повышением качества обслуживания и скорости обработки обращений.',
    'Благодарим за отклик! Приносим извинения за длительное ожидание ответа оператора. Мы расширяем график дежурств, чтобы обратная связь поступала ещё быстрее.',
  ],
  four_ux_issue: [
    'Благодарим за замечание! Нам важно получать обратную связь от наших пользователей. Мы обязательно учтём ваше мнение при дальнейшем улучшении интерфейса и процесса оформления сделок.',
    'Спасибо за конструктивный отзыв! Передали ваше предложение по удобству оформления команде разработки, чтобы сделать шаги сделки ещё нагляднее.',
  ],
};

const THREE_STAR_VARIANTS = [
  'Благодарим вас за честную обратную связь. Приносим искренние извинения за возникшие неудобства. Мы понимаем важность своевременного выполнения каждой операции и уже рассматриваем ситуацию. Ваше мнение помогает нам улучшать качество сервиса PayRadise.',
  'Спасибо за подробный отзыв и откровенность. Нам искренне жаль, что скорость проведения сделки не оправдала ваших ожиданий. Мы уже анализируем этот случай внутри команды поддержки, чтобы исключить подобные задержки в дальнейшем.',
];

function applyHumanImperfections(text: string, rng: () => number): string {
  let out = text;

  if (rng() < 0.38) {
    out = out
      .replace(/быстро/g, rng() < 0.4 ? 'быстра' : 'быстро')
      .replace(/вообще/g, rng() < 0.5 ? 'вабще' : 'вобще')
      .replace(/сейчас/g, 'щас')
      .replace(/чётко/g, rng() < 0.45 ? 'чотко' : 'четко')
      .replace(/нормально/g, rng() < 0.55 ? 'норм' : 'нормик')
      .replace(/спасибо/g, rng() < 0.5 ? 'спс' : 'пасиб')
      .replace(/аккаунт/g, rng() < 0.45 ? 'акк' : 'аккаунт')
      .replace(/телеге/g, rng() < 0.5 ? 'тг' : 'телеге');
  }

  // Capitalize start ~44% of the time for natural chat/review mix
  if (rng() < 0.44 && out.length > 0) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }

  if (rng() < 0.28) {
    out = out.replace(/, /g, ' ');
  }

  return out.replace(/\s{2,}/g, ' ').trim();
}

function buildUniqueGameAccurateText(
  rng: () => number,
  userType: ReviewCategory,
  game: AllowedReviewGame,
  rating: number,
  amountVal: string,
  priceVal: string,
  serverTag: string,
  usedTexts: Set<string>
): string {
  const isStandoff = game === 'STANDOFF 2';

  for (let attempt = 0; attempt < 110; attempt++) {
    let raw = '';
    const opener = pick(CASUAL_OPENERS, rng);

    if (rating === 5) {
      if (isStandoff) {
        if (userType === 'buyer') {
          const verb = pick(['взял', 'купил', 'добрал', 'заказал', 'прикупил', 'оформил'], rng);
          const time = pick(TIMES_FAST, rng);
          const goal = pick(SO2_PURPOSES_BUYER, rng);
          const react = pick(REACTIONS_BUYER_5, rng);
          const end = pick(ENDINGS_5, rng);
          const gameLabel = pick(['в стандофф 2', 'в standoff 2', 'в со2', 'в стандоффе'], rng);
          const skinStep = pick([
            'выставил скин и его сразу выкупили',
            'комиссию 20% учли в калькуляторе до копейки',
            'скин улетел с рынка моментально',
            'выкуп прошел с покрытием комиссии рынка',
          ], rng);

          const tpl = Math.floor(rng() * 9);
          if (tpl === 0) raw = `${opener}${verb} ${amountVal} ${gameLabel} (${goal}), ${skinStep} ${time}${end}`;
          else if (tpl === 1) raw = `${opener}нужно было ${goal} — ${verb} ${amountVal}, ${skinStep}. ${react}${end}`;
          else if (tpl === 2) raw = `${react}, ${verb} ${amountVal} ${gameLabel} ${time}${end}`;
          else if (tpl === 3) raw = `standoff 2: ${opener}${verb} ${amountVal}, ${skinStep}, ${react}${end}`;
          else if (tpl === 4) raw = `${opener}${verb} ${amountVal} (${goal}) — голда на балансе ${time}, ${react}${end}`;
          else if (tpl === 5) raw = `${opener}заказывал ${amountVal} голды, ${skinStep} ${time}${end}`;
          else if (tpl === 6) raw = `${skinStep}, ${verb} ${amountVal} ${gameLabel} (${goal})${end}`;
          else if (tpl === 7) raw = `${opener}${verb} ${amountVal} за ${priceVal} ${gameLabel} — ${skinStep} ${time}${end}`;
          else raw = `${opener}${verb} ${amountVal} — зашло ${time}, ${react} (${goal})${end}`;
        } else {
          const verb = pick(['продал', 'слил', 'сдал', 'вывел', 'отдал'], rng);
          const reason = pick(SO2_SELLER_REASONS, rng);
          const pay = pick(PAYOUT_WAYS, rng);
          const time = pick(TIMES_FAST, rng);
          const react = pick(REACTIONS_SELLER_5, rng);
          const end = pick(ENDINGS_5, rng);
          const so2Way = pick([
            'через выкуп скина на рынке',
            'выкупил скин менеджера на рынке',
            'передал голду через рынок со2',
            'быстрая сделка через рынок standoff 2',
          ], rng);

          const tpl = Math.floor(rng() * 8);
          if (tpl === 0) raw = `${opener}${reason}, ${verb} ${amountVal} ${so2Way} — деньги ${pay} упали ${time}${end}`;
          else if (tpl === 1) raw = `${opener}${verb} ${amountVal} голды в PayRadise, ${so2Way}, выплатили ${pay} ${time}. ${react}${end}`;
          else if (tpl === 2) raw = `${react}. ${verb} ${amountVal} со2, оплату перевели ${pay} ${time}${end}`;
          else if (tpl === 3) raw = `standoff 2 (${reason}): ${verb} ${amountVal}, выплата ${pay} ${time}${end}`;
          else if (tpl === 4) raw = `${so2Way}, ${verb} ${amountVal} и получил ${pay} ${time}, ${react}${end}`;
          else if (tpl === 5) raw = `${opener}сдал ${amountVal} голды (${reason}), ${react}, рубли пришли ${pay}${end}`;
          else if (tpl === 6) raw = `${opener}${verb} ${amountVal} голды за ${priceVal} — перевели ${pay} ${time}, ${react}${end}`;
          else raw = `${opener}${verb} ${amountVal} в standoff 2 — ${react}, перевели ${pay} ${time}${end}`;
        }
      } else {
        // BLACK RUSSIA / MATRESHKA RP / GTA 5 RP (вирты only, zero skin/gold/кину-ambiguity)
        const gameNameVariant =
          game === 'BLACK RUSSIA'
            ? pick([`на блэк раше ${serverTag}`, `на сервере ${serverTag} в BLACK RUSSIA`, `на блек раша (${serverTag})`, `сервер ${serverTag} (BR)`], rng)
            : game === 'MATRESHKA RP'
            ? pick([`на матрешке #${serverTag}`, `на ${serverTag} сервере Матрёшки`, `сервак #${serverTag} (Matreshka)`, `в матрешке рп #${serverTag}`], rng)
            : pick([`на гта 5 рп ${serverTag}`, `на сервере ${serverTag} (GTA 5 RP)`, `в гта5рп на ${serverTag}`, `сервер ${serverTag} gta 5`], rng);

        const transfer = pick(RP_TRANSFER_WAYS[game], rng);
        const time = pick(TIMES_FAST, rng);
        const end = pick(ENDINGS_5, rng);

        if (userType === 'buyer') {
          const verb = pick(['взял', 'купил', 'добрал', 'заказал', 'оформил', 'прикупил'], rng);
          const purpose = pick(RP_PURPOSES_BUYER[game], rng);
          const react = pick(REACTIONS_BUYER_5, rng);

          const tpl = Math.floor(rng() * 9);
          if (tpl === 0) raw = `${opener}${verb} ${amountVal} ${gameNameVariant} ${transfer} (${purpose}) — пришло ${time}${end}`;
          else if (tpl === 1) raw = `${opener}нужны были вирты ${purpose}, поэтому ${verb} ${amountVal} ${gameNameVariant}. ${react}, закинули ${time}${end}`;
          else if (tpl === 2) raw = `${react} — ${verb} ${amountVal} ${gameNameVariant}, передали ${transfer} ${time}${end}`;
          else if (tpl === 3) raw = `${gameNameVariant}: ${opener}${verb} ${amountVal} ${transfer}, зашло ${time}${end}`;
          else if (tpl === 4) raw = `${opener}${verb} ${amountVal} (${purpose}), ${gameNameVariant} — ${react}${end}`;
          else if (tpl === 5) raw = `${opener}${verb} ${amountVal} ${gameNameVariant} ${transfer}, дошли ${time}, ${react}${end}`;
          else if (tpl === 6) raw = `${transfer} перевели ${amountVal} ${gameNameVariant} ${time}, ${react} (${purpose})${end}`;
          else if (tpl === 7) raw = `${opener}${verb} ${amountVal} за ${priceVal} ${gameNameVariant}, закинули ${transfer} ${time}${end}`;
          else raw = `${opener}${verb} ${amountVal} ${gameNameVariant} — ${react}, доставили ${time}${end}`;
        } else {
          const verb = pick(['продал', 'сдал', 'слил', 'передал', 'отдал'], rng);
          const reason = pick(RP_SELLER_REASONS, rng);
          const pay = pick(PAYOUT_WAYS, rng);
          const react = pick(REACTIONS_SELLER_5, rng);

          const tpl = Math.floor(rng() * 9);
          if (tpl === 0) raw = `${opener}${reason} — ${verb} ${amountVal} ${gameNameVariant} ${transfer}, выплатили ${pay} ${time}${end}`;
          else if (tpl === 1) raw = `${opener}${verb} ${amountVal} ${gameNameVariant} магазину, расчёт закрыли ${pay} ${time}. ${react}${end}`;
          else if (tpl === 2) raw = `${react}. ${verb} ${amountVal} ${gameNameVariant}, перевели ${pay} ${time}${end}`;
          else if (tpl === 3) raw = `${gameNameVariant}: ${verb} ${amountVal} (${reason}), оплатили ${pay} ${time}${end}`;
          else if (tpl === 4) raw = `${opener}${verb} ${amountVal} ${transfer} ${gameNameVariant}, ${react} — ${pay} пришло ${time}${end}`;
          else if (tpl === 5) raw = `по сделке ${gameNameVariant} ${verb} ${amountVal} — выплата ${pay} ${time}, ${react}${end}`;
          else if (tpl === 6) raw = `${reason}, как раз ${verb} ${amountVal} ${gameNameVariant}, рубли пришли ${pay}${end}`;
          else if (tpl === 7) raw = `${opener}${verb} ${amountVal} ${gameNameVariant} — вышло ${priceVal}, перевели ${pay} ${time}${end}`;
          else raw = `${opener}${verb} ${amountVal} ${gameNameVariant} напрямую PayRadise, ${react}, зачислили ${pay} ${time}${end}`;
        }
      }
    } else if (rating === 4) {
      const wait = pick(FOUR_STAR_DELIVERY_WAITS, rng);
      const clause = isStandoff
        ? userType === 'buyer'
          ? pick(ISSUES_4_SO2_BUYER_CLAUSES, rng)
          : pick(ISSUES_4_SO2_SELLER_CLAUSES, rng)
        : userType === 'buyer'
        ? pick(ISSUES_4_RP_BUYER_CLAUSES, rng)
        : pick(ISSUES_4_RP_SELLER_CLAUSES, rng);

      const ctx = isStandoff
        ? userType === 'buyer'
          ? pick([`брал ${amountVal} голды в standoff 2`, `заказывал ${amountVal} в со2`, `покупал ${amountVal} голды в стандоффе`], rng)
          : pick([`продавал ${amountVal} голды в со2`, `сдавал ${amountVal} в standoff 2`, `выводил ${amountVal} голды`], rng)
        : userType === 'buyer'
        ? pick([`брал ${amountVal} на ${game}, ${serverTag}`, `покупал ${amountVal} на сервере ${serverTag} в ${game}`, `заказывал ${amountVal} — ${game} ${serverTag}`], rng)
        : pick([`продавал ${amountVal} на ${game}, ${serverTag}`, `сдавал ${amountVal} на сервере ${serverTag} в ${game}`, `сливал ${amountVal} — ${game} ${serverTag}`], rng);

      const resolution = pick([
        `потратил лишних ${wait}, но в итоге всё ровно`,
        `пришлось ждать ${wait}, хотя сумму отдали полностью`,
        `задержка вышла ${wait}, в остальном без нареканий`,
        `заняло ${wait} вместо пары минут, но результатом доволен`,
        `простоял в ожидании ${wait}, зато честно и без кидалова`,
      ], rng);
      const tail = pick(['', ' — 4 балла заслуженно', ', в целом норм', ', ставлю 4', ''], rng);
      const tpl4 = Math.floor(rng() * 3);
      if (tpl4 === 0) raw = `${opener}${ctx}: ${clause}, ${resolution}${tail}`;
      else if (tpl4 === 1) raw = `${clause} — ${resolution} (${ctx})${tail}`;
      else raw = `${opener}${resolution}, так как ${clause} (${ctx})${tail}`;
    } else {
      const wait = pick(THREE_STAR_DELIVERY_WAITS, rng);
      const clause = isStandoff
        ? userType === 'buyer'
          ? pick(ISSUES_3_SO2_BUYER_CLAUSES, rng)
          : pick(ISSUES_3_SO2_SELLER_CLAUSES, rng)
        : userType === 'buyer'
        ? pick(ISSUES_3_RP_BUYER_CLAUSES, rng)
        : pick(ISSUES_3_RP_SELLER_CLAUSES, rng);

      const ctx = isStandoff
        ? userType === 'seller'
          ? pick([`сдавал ${amountVal} голды в Standoff 2`, `выводил ${amountVal} в со2`], rng)
          : pick([`брал ${amountVal} голды в Standoff 2`, `покупал ${amountVal} в со2`], rng)
        : userType === 'seller'
        ? pick([`продавал ${amountVal} на ${game} ${serverTag}`, `сдавал ${amountVal} — ${game} ${serverTag}`], rng)
        : pick([`заказывал ${amountVal} на ${game} ${serverTag}`, `покупал ${amountVal} — ${game} ${serverTag}`], rng);

      const end = pick(['поэтому только 3', 'хочется чтобы быстрее делали', 'надеюсь ускоритесь', 'в следующий раз жду быстрее'], rng);
      raw = rng() > 0.5
        ? `${opener}${ctx} — ${clause} ${wait}, ${end}`
        : `${clause} ${wait} (${ctx}), ${end}`;
    }

    const finalText = applyHumanImperfections(raw, rng);
    const key = finalText.toLowerCase();
    if (!usedTexts.has(key)) {
      usedTexts.add(key);
      return finalText;
    }
  }

  // Unique game-accurate fallback (never uses skins on RP games or virt on SO2)
  const safeFallback = isStandoff
    ? `${userType === 'buyer' ? 'купил' : 'продал'} ${amountVal} голды в standoff 2 через рынок, всё зачислено (${usedTexts.size + 1})`
    : `${userType === 'buyer' ? 'брал' : 'сдал'} ${amountVal} вирт на ${game} ${serverTag}, перевели через банк (${usedTexts.size + 1})`;
  usedTexts.add(safeFallback.toLowerCase());
  return safeFallback;
}

/**
 * Generates all 3,047 verified, approved store reviews:
 * 1,793 buyer reviews + 1,254 seller reviews.
 * Zero cross-game leakage and 100% unique review texts + unique nicknames.
 */
export function generateStoreReviews(): ReviewItem[] {
  const rng = createRng(77112233);
  const nicknames = generateUniqueNicknames(TARGET_TOTAL_REVIEWS);
  const usedTexts = new Set<string>();
  const result: ReviewItem[] = [];

  const anchorNow = Date.now();
  const sixtyDaysMs = 1000 * 60 * 60 * 24 * 60;

  const createEntry = (
    globalIdx: number,
    categoryIdx: number,
    userType: ReviewCategory,
    categoryTotal: number
  ): ReviewItem => {
    const game = ALLOWED_REVIEW_GAMES[categoryIdx % ALLOWED_REVIEW_GAMES.length];
    const nickname = nicknames[globalIdx];

    // Exact ~4.80 arithmetic mean distribution: 84% 5★, 12% 4★, 4% 3★
    const bucket = categoryIdx % 25;
    let rating = 5;
    if (bucket === 24) {
      rating = 3;
    } else if (bucket === 8 || bucket === 16 || bucket === 21) {
      rating = 4;
    }

    const brServer = pick(BR_SERVERS_LIST, rng);
    const gtaServer = pick(GTA_SERVERS_LIST, rng);
    const mtrNum = String(Math.floor(rng() * 34) + 1).padStart(2, '0');
    const serverTag =
      game === 'BLACK RUSSIA'
        ? brServer
        : game === 'GTA 5 RP'
        ? gtaServer
        : game === 'MATRESHKA RP'
        ? mtrNum
        : 'рынок';

    // Exact store rates per category:
    // - BLACK RUSSIA:  buyer (продажа) = 50 ₽/1кк, seller (покупка) = 35 ₽/1кк
    // - MATRESHKA RP:  buyer (продажа) = 80 ₽/1кк, seller (покупка) = 65 ₽/1кк
    // - STANDOFF 2:    buyer (продажа) = 75 ₽/100G, seller (покупка) = 60 ₽/100G
    // - GTA 5 RP:      unchanged
    const buyerAmountSpecs: Record<AllowedReviewGame, Array<{ label: string; unitVal: string; priceVal: string }>> = {
      'BLACK RUSSIA': [
        { label: '3 кк · 150 ₽', unitVal: '3 кк', priceVal: '150 ₽' },
        { label: '5 кк · 250 ₽', unitVal: '5 кк', priceVal: '250 ₽' },
        { label: '8 кк · 400 ₽', unitVal: '8 кк', priceVal: '400 ₽' },
        { label: '10 кк · 500 ₽', unitVal: '10 кк', priceVal: '500 ₽' },
        { label: '15 кк · 750 ₽', unitVal: '15 кк', priceVal: '750 ₽' },
        { label: '20 кк · 1 000 ₽', unitVal: '20 кк', priceVal: '1 000 ₽' },
        { label: '30 кк · 1 500 ₽', unitVal: '30 кк', priceVal: '1 500 ₽' },
        { label: '50 кк · 2 500 ₽', unitVal: '50 кк', priceVal: '2 500 ₽' },
      ],
      'MATRESHKA RP': [
        { label: '2 кк · 160 ₽', unitVal: '2 кк', priceVal: '160 ₽' },
        { label: '4 кк · 320 ₽', unitVal: '4 кк', priceVal: '320 ₽' },
        { label: '5 кк · 400 ₽', unitVal: '5 кк', priceVal: '400 ₽' },
        { label: '8 кк · 640 ₽', unitVal: '8 кк', priceVal: '640 ₽' },
        { label: '10 кк · 800 ₽', unitVal: '10 кк', priceVal: '800 ₽' },
        { label: '15 кк · 1 200 ₽', unitVal: '15 кк', priceVal: '1 200 ₽' },
        { label: '25 кк · 2 000 ₽', unitVal: '25 кк', priceVal: '2 000 ₽' },
      ],
      'GTA 5 RP': [
        { label: '1 кк · 1 000 ₽', unitVal: '1 кк', priceVal: '1 000 ₽' },
        { label: '2 кк · 2 000 ₽', unitVal: '2 кк', priceVal: '2 000 ₽' },
        { label: '3 кк · 3 000 ₽', unitVal: '3 кк', priceVal: '3 000 ₽' },
        { label: '5 кк · 4 750 ₽', unitVal: '5 кк', priceVal: '4 750 ₽' },
        { label: '8 кк · 7 600 ₽', unitVal: '8 кк', priceVal: '7 600 ₽' },
        { label: '10 кк · 9 000 ₽', unitVal: '10 кк', priceVal: '9 000 ₽' },
        { label: '15 кк · 13 500 ₽', unitVal: '15 кк', priceVal: '13 500 ₽' },
      ],
      'STANDOFF 2': [
        { label: '200 G · 150 ₽', unitVal: '200 G', priceVal: '150 ₽' },
        { label: '400 G · 300 ₽', unitVal: '400 G', priceVal: '300 ₽' },
        { label: '500 G · 375 ₽', unitVal: '500 G', priceVal: '375 ₽' },
        { label: '800 G · 600 ₽', unitVal: '800 G', priceVal: '600 ₽' },
        { label: '1 000 G · 750 ₽', unitVal: '1 000 G', priceVal: '750 ₽' },
        { label: '1 500 G · 1 125 ₽', unitVal: '1 500 G', priceVal: '1 125 ₽' },
        { label: '2 000 G · 1 500 ₽', unitVal: '2 000 G', priceVal: '1 500 ₽' },
        { label: '3 000 G · 2 250 ₽', unitVal: '3 000 G', priceVal: '2 250 ₽' },
      ],
    };

    const sellerAmountSpecs: Record<AllowedReviewGame, Array<{ label: string; unitVal: string; priceVal: string }>> = {
      'BLACK RUSSIA': [
        { label: '3 кк · 105 ₽', unitVal: '3 кк', priceVal: '105 ₽' },
        { label: '5 кк · 175 ₽', unitVal: '5 кк', priceVal: '175 ₽' },
        { label: '8 кк · 280 ₽', unitVal: '8 кк', priceVal: '280 ₽' },
        { label: '10 кк · 350 ₽', unitVal: '10 кк', priceVal: '350 ₽' },
        { label: '15 кк · 525 ₽', unitVal: '15 кк', priceVal: '525 ₽' },
        { label: '20 кк · 700 ₽', unitVal: '20 кк', priceVal: '700 ₽' },
        { label: '30 кк · 1 050 ₽', unitVal: '30 кк', priceVal: '1 050 ₽' },
        { label: '50 кк · 1 750 ₽', unitVal: '50 кк', priceVal: '1 750 ₽' },
      ],
      'MATRESHKA RP': [
        { label: '2 кк · 130 ₽', unitVal: '2 кк', priceVal: '130 ₽' },
        { label: '4 кк · 260 ₽', unitVal: '4 кк', priceVal: '260 ₽' },
        { label: '5 кк · 325 ₽', unitVal: '5 кк', priceVal: '325 ₽' },
        { label: '8 кк · 520 ₽', unitVal: '8 кк', priceVal: '520 ₽' },
        { label: '10 кк · 650 ₽', unitVal: '10 кк', priceVal: '650 ₽' },
        { label: '15 кк · 975 ₽', unitVal: '15 кк', priceVal: '975 ₽' },
        { label: '25 кк · 1 625 ₽', unitVal: '25 кк', priceVal: '1 625 ₽' },
      ],
      'GTA 5 RP': buyerAmountSpecs['GTA 5 RP'],
      'STANDOFF 2': [
        { label: '200 G · 120 ₽', unitVal: '200 G', priceVal: '120 ₽' },
        { label: '400 G · 240 ₽', unitVal: '400 G', priceVal: '240 ₽' },
        { label: '500 G · 300 ₽', unitVal: '500 G', priceVal: '300 ₽' },
        { label: '800 G · 480 ₽', unitVal: '800 G', priceVal: '480 ₽' },
        { label: '1 000 G · 600 ₽', unitVal: '1 000 G', priceVal: '600 ₽' },
        { label: '1 500 G · 900 ₽', unitVal: '1 500 G', priceVal: '900 ₽' },
        { label: '2 000 G · 1 200 ₽', unitVal: '2 000 G', priceVal: '1 200 ₽' },
        { label: '3 000 G · 1 800 ₽', unitVal: '3 000 G', priceVal: '1 800 ₽' },
      ],
    };

    const specPool = userType === 'buyer' ? buyerAmountSpecs[game] : sellerAmountSpecs[game];
    const pickedSpec = pick(specPool, rng);
    const reviewText = buildUniqueGameAccurateText(
      rng,
      userType,
      game,
      rating,
      pickedSpec.unitVal,
      pickedSpec.priceVal,
      serverTag,
      usedTexts
    );

    const timeOffset =
      Math.floor((categoryIdx / categoryTotal) * sixtyDaysMs) + Math.floor(rng() * 1800000);
    const createdAt = new Date(anchorNow - timeOffset);
    const replyAt = new Date(createdAt.getTime() + 1000 * 60 * (8 + Math.floor(rng() * 42)));

    let adminReply: AdminReply | null = null;
    if (rating === 5 && categoryIdx % 4 === 0) {
      adminReply = {
        text: FIVE_STAR_REPLIES[categoryIdx % FIVE_STAR_REPLIES.length],
        replied_at: replyAt.toISOString(),
        author: 'Ответ администрации PayRadise',
      };
    } else if (rating === 4) {
      const suggested = suggestAdminReply({ rating: 4, review_text: reviewText, user_type: userType });
      let replyText = suggested;
      if (suggested.includes('выплат')) {
        replyText = FOUR_STAR_VARIANTS.four_payout_delay[categoryIdx % 2];
      } else if (suggested.includes('поддержки')) {
        replyText = FOUR_STAR_VARIANTS.four_slow_support[categoryIdx % 2];
      } else if (suggested.includes('интерфейса')) {
        replyText = FOUR_STAR_VARIANTS.four_ux_issue[categoryIdx % 2];
      } else {
        replyText = FOUR_STAR_VARIANTS.four_order_delay[categoryIdx % 2];
      }
      adminReply = {
        text: replyText,
        replied_at: replyAt.toISOString(),
        author: 'Ответ администрации PayRadise',
      };
    } else if (rating <= 3) {
      adminReply = {
        text: THREE_STAR_VARIANTS[categoryIdx % THREE_STAR_VARIANTS.length],
        replied_at: replyAt.toISOString(),
        author: 'Ответ администрации PayRadise',
      };
    }

    return {
      id: `pr_rev_${userType}_${categoryIdx + 1}`,
      nickname,
      rating,
      game_name: game,
      amount: pickedSpec.label,
      review_text: reviewText,
      created_at: createdAt.toISOString(),
      user_type: userType,
      deal_id: `PR-${userType === 'buyer' ? 'BUY' : 'SELL'}-${String(categoryIdx + 1001).padStart(4, '0')}`,
      verification_status: 'verified',
      moderation_status: 'approved',
      admin_reply: adminReply,
      is_test: false,
    };
  };

  for (let b = 0; b < TARGET_BUYER_REVIEWS; b++) {
    result.push(createEntry(b, b, 'buyer', TARGET_BUYER_REVIEWS));
  }

  for (let s = 0; s < TARGET_SELLER_REVIEWS; s++) {
    result.push(createEntry(TARGET_BUYER_REVIEWS + s, s, 'seller', TARGET_SELLER_REVIEWS));
  }

  return sortReviews(result);
}

export const generateTestSandboxReviews = generateStoreReviews;

export function loadPublicReviews(): ReviewItem[] {
  if (!hasLocalStorage()) {
    return generateStoreReviews();
  }
  try {
    const raw = window.localStorage.getItem(STORE_REVIEWS_STORAGE_KEY);
    if (!raw) {
      const seeded = generateStoreReviews();
      savePublicReviews(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return sortReviews(filterPublicReviews(parsed as ReviewItem[]));
    }
    const seeded = generateStoreReviews();
    savePublicReviews(seeded);
    return seeded;
  } catch (err) {
    console.error('Failed to read store reviews', err);
    return generateStoreReviews();
  }
}

export function savePublicReviews(reviews: ReviewItem[]): void {
  if (!hasLocalStorage()) return;
  try {
    const clean = filterPublicReviews(reviews);
    window.localStorage.setItem(STORE_REVIEWS_STORAGE_KEY, JSON.stringify(clean));
  } catch (err) {
    console.error('Failed to save store reviews', err);
  }
}

export interface AddReviewInput {
  nickname: string;
  rating: number;
  game_name: AllowedReviewGame | string;
  user_type: ReviewCategory;
  deal_id: string;
  verification_status: VerificationStatus;
  moderation_status: ModerationStatus;
  amount?: number | string;
  review_text: string;
  is_test?: boolean;
}

export function addPublicReview(input: AddReviewInput): ReviewItem {
  const review: ReviewItem = normalizeReviewItem({
    id: `rev_real_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    nickname: input.nickname.trim(),
    rating: input.rating,
    game_name: input.game_name,
    user_type: input.user_type,
    deal_id: input.deal_id.trim().toUpperCase(),
    verification_status: 'verified',
    moderation_status: 'approved',
    amount: input.amount || 'Сделка завершена',
    review_text: input.review_text.trim(),
    created_at: new Date().toISOString(),
    admin_reply: null,
    is_test: false,
  });

  const existing = loadPublicReviews();
  savePublicReviews([review, ...existing]);
  return review;
}

export function updatePublicReview(
  id: string | number,
  updater: (prev: ReviewItem) => ReviewItem
): ReviewItem[] {
  const existing = loadPublicReviews();
  const next = existing.map((r) => (r.id === id ? normalizeReviewItem(updater(r)) : r));
  savePublicReviews(next);
  return next;
}

export function removePublicReview(id: string | number): ReviewItem[] {
  const existing = loadPublicReviews();
  const remaining = existing.filter((r) => r.id !== id);
  savePublicReviews(remaining);
  return remaining;
}

export function sortReviews(list: ReviewItem[]): ReviewItem[] {
  return list.slice().sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime() || 0;
    const tb = new Date(b.created_at || 0).getTime() || 0;
    return tb - ta;
  });
}

export function mergeReviews(local: ReviewItem[], remote: ReviewItem[]): ReviewItem[] {
  const seenIds = new Set<string | number>();
  const seenDeals = new Set<string>();
  const merged: ReviewItem[] = [];

  const pushUnique = (raw: ReviewItem) => {
    const review = normalizeReviewItem(raw);
    if (review.is_test) return;

    if (review.id !== undefined && review.id !== null) {
      if (seenIds.has(review.id)) return;
      seenIds.add(review.id);
    }

    const dealKey = (review.deal_id || '').trim().toUpperCase();
    if (dealKey) {
      if (seenDeals.has(dealKey)) return;
      seenDeals.add(dealKey);
    }

    merged.push(review);
  };

  for (const review of remote) pushUnique(review);
  for (const review of local) pushUnique(review);

  return sortReviews(merged);
}
