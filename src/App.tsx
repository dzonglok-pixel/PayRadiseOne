/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  GAMES,
  SUPPORT_URL,
  PROMO_CODES,
  MARKET_DELIVERY_GAME_KEYS,
  GameConfig,
} from './data/games.ts';
import {
  calculateFromVirtual,
  calculateFromMoney,
  formatMoney,
  formatAmountValue,
  formatTierLabel,
} from './utils/pricing.ts';
import {
  buildBuyOrderUrl,
  buildSellUrl,
} from './utils/order.ts';
import {
  getCurrentSession,
  setCurrentSession,
  clearCurrentSession,
  findUserByNickname,
  registerUser,
  hashPassword,
  validateNickname,
  validatePassword,
} from './utils/auth.ts';
import { db, ReviewCategory, ReviewItem } from './utils/supabase.ts';
import {
  DealRecord,
  loadDeals,
  createDeal,
  getDealsForUser,
} from './utils/deals.ts';
import {
  loadPublicReviews,
  addPublicReview,
  computeStoreStats,
  sortReviews,
  mergeReviews,
  normalizeReviewItem,
} from './utils/reviews.ts';
import { ReviewsScreen } from './components/ReviewsScreen.tsx';

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        ready: () => void;
        expand: () => void;
        disableVerticalSwipes?: () => void;
        openTelegramLink?: (url: string) => void;
        openLink?: (url: string) => void;
        initData?: string;
      };
    };
  }
}

type ScreenType =
  | 'home'
  | 'actions'
  | 'servers'
  | 'buy'
  | 'orderGuide'
  | 'deliveryInfo'
  | 'info'
  | 'privacy'
  | 'agreement'
  | 'auth'
  | 'profile'
  | 'reviews';

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenType>('home');
  const [selectedGameKey, setSelectedGameKey] = useState<string>('br');
  const [selectedServer, setSelectedServer] = useState<string>('');
  const [serverSearch, setServerSearch] = useState<string>('');

  // Authentication & Profile state
  const [currentUser, setCurrentUser] = useState<string | null>(() => getCurrentSession());
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [authNickname, setAuthNickname] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [authGeneralError, setAuthGeneralError] = useState<string | null>(null);
  const [authNickError, setAuthNickError] = useState<string | null>(null);
  const [authPassError, setAuthPassError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  // Buy form state
  const [nickname, setNickname] = useState<string>(() => getCurrentSession() || '');
  const [deliveryMethod, setDeliveryMethod] = useState<'trade' | 'bank' | 'market'>('trade');
  const [bankAccount, setBankAccount] = useState<string>('');
  const [promoCode, setPromoCode] = useState<string>('');
  const [virtualAmountStr, setVirtualAmountStr] = useState<string>('');
  const [moneyAmountStr, setMoneyAmountStr] = useState<string>('');
  const [lastEdited, setLastEdited] = useState<'virtual' | 'money'>('virtual');

  // Buy form error state
  const [buyError, setBuyError] = useState<string | null>(null);

  // Reviews & Deals state (unified verified store reviews)
  const [publicReviews, setPublicReviews] = useState<ReviewItem[]>(() => loadPublicReviews());
  const [deals, setDeals] = useState<DealRecord[]>(() => loadDeals());
  const [prefilledDealId, setPrefilledDealId] = useState<string | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState<boolean>(false);

  const currentGame: GameConfig = GAMES[selectedGameKey] || GAMES.br;

  // Telegram WebApp initialization
  useEffect(() => {
    if (window.Telegram?.WebApp) {
      try {
        window.Telegram.WebApp.ready();
        window.Telegram.WebApp.expand();
        if (window.Telegram.WebApp.disableVerticalSwipes) {
          window.Telegram.WebApp.disableVerticalSwipes();
        }
      } catch (err) {
        console.error('Telegram WebApp init error', err);
      }
    }
  }, []);

  // Check URL params (?autostart=1 or ?game=br, etc.)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gameParam = params.get('game');
    const screenParam = params.get('screen') as ScreenType | null;

    if (gameParam && GAMES[gameParam]) {
      setSelectedGameKey(gameParam);
      setDeliveryMethod(MARKET_DELIVERY_GAME_KEYS.includes(gameParam) ? 'market' : 'trade');
    }
    if (screenParam) {
      setActiveScreen(screenParam);
    }
  }, []);

  const openExternal = (url: string) => {
    if (window.Telegram?.WebApp) {
      if (url.startsWith('https://t.me/') && typeof window.Telegram.WebApp.openTelegramLink === 'function') {
        window.Telegram.WebApp.openTelegramLink(url);
        return;
      }
      if (typeof window.Telegram.WebApp.openLink === 'function') {
        window.Telegram.WebApp.openLink(url);
        return;
      }
    }
    try {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      window.location.href = url;
    }
  };

  const handleSelectGame = (key: string) => {
    setSelectedGameKey(key);
    setSelectedServer('');
    setNickname(currentUser || '');
    setBankAccount('');
    setPromoCode('');
    setVirtualAmountStr('');
    setMoneyAmountStr('');
    setDeliveryMethod(MARKET_DELIVERY_GAME_KEYS.includes(key) ? 'market' : 'trade');
    setLastEdited('virtual');
    setServerSearch('');
    setBuyError(null);
    setActiveScreen('actions');
  };

  const handleOpenBuyFlow = () => {
    setBuyError(null);
    if (currentGame.autoSelectServer) {
      setSelectedServer(currentGame.autoSelectServer);
      setActiveScreen('buy');
    } else {
      setServerSearch('');
      setActiveScreen('servers');
    }
  };

  const handleSelectServer = (serverName: string) => {
    setSelectedServer(serverName);
    setBuyError(null);
    setActiveScreen('buy');
  };

  // Promo code validation
  const promoStatus = useMemo(() => {
    const clean = promoCode.trim().toUpperCase();
    if (!clean) return null;
    if (PROMO_CODES[clean]) {
      return {
        type: 'success',
        text: `Промокод активирован: скидка ${PROMO_CODES[clean]}%`,
      };
    }
    return {
      type: 'warning',
      text: 'Промокод не найден.\nЗаказ будет оформлен без скидки.',
    };
  }, [promoCode]);

  // Pricing calculations
  const calculation = useMemo(() => {
    if (lastEdited === 'money') {
      return calculateFromMoney(moneyAmountStr, currentGame, promoCode);
    } else {
      return calculateFromVirtual(virtualAmountStr, currentGame, promoCode);
    }
  }, [lastEdited, moneyAmountStr, virtualAmountStr, currentGame, promoCode]);

  // Sync inputs when edited
  const handleVirtualAmountChange = (val: string) => {
    setLastEdited('virtual');
    setVirtualAmountStr(val);
    const res = calculateFromVirtual(val, currentGame, promoCode);
    setMoneyAmountStr(res.total > 0 ? Math.round(res.total).toString() : '');
  };

  const handleMoneyAmountChange = (val: string) => {
    setLastEdited('money');
    setMoneyAmountStr(val);
    const res = calculateFromMoney(val, currentGame, promoCode);
    setVirtualAmountStr(res.virtualAmount > 0 ? Number(res.virtualAmount.toFixed(2)).toString() : '');
  };

  const handlePromoChange = (val: string) => {
    setPromoCode(val);
    if (lastEdited === 'money') {
      const res = calculateFromMoney(moneyAmountStr, currentGame, val);
      setVirtualAmountStr(res.virtualAmount > 0 ? Number(res.virtualAmount.toFixed(2)).toString() : '');
    } else {
      const res = calculateFromVirtual(virtualAmountStr, currentGame, val);
      setMoneyAmountStr(res.total > 0 ? Math.round(res.total).toString() : '');
    }
  };

  const handleBuySubmit = () => {
    setBuyError(null);

    const cleanNick = nickname.trim();
    if (!cleanNick) {
      setBuyError('Пожалуйста, введите ваш игровой никнейм');
      return;
    }

    if (!currentGame.autoSelectServer && !selectedServer) {
      setBuyError('Пожалуйста, выберите игровой сервер');
      return;
    }

    if (deliveryMethod === 'bank' && !bankAccount.trim()) {
      setBuyError('Пожалуйста, укажите номер банковского счёта для получения');
      return;
    }

    if (calculation.virtualAmount <= 0 || calculation.total <= 0) {
      setBuyError('Пожалуйста, укажите количество валюты');
      return;
    }

    const amountUnit = currentGame.goldMode ? 'G' : 'кк';
    const created = createDeal({
      nickname: cleanNick,
      game_name: currentGame.name,
      user_type: 'buyer',
      amount: `${formatAmountValue(calculation.virtualAmount)} ${amountUnit} · ${formatMoney(calculation.total)}`,
      server_name: selectedServer,
      status: 'pending',
    });
    setDeals((prev) => [created, ...prev]);

    const managerUrl = buildBuyOrderUrl({
      gameName: currentGame.name,
      serverName: selectedServer,
      nickname: cleanNick,
      deliveryMethod,
      bankAccount,
      virtualAmount: calculation.virtualAmount,
      rate: calculation.rate,
      rateSuffix: currentGame.rateSuffix,
      total: calculation.total,
      promoCode,
      promoDiscount: calculation.promoDiscount,
      isMarketDelivery,
      goldMode: currentGame.goldMode,
    });
    openExternal(managerUrl);
  };

  const handleSellClick = () => {
    const sellerNick = currentUser || nickname.trim() || 'Гость';
    const created = createDeal({
      nickname: sellerNick,
      game_name: currentGame.name,
      user_type: 'seller',
      amount: currentGame.goldMode ? 'Продажа голды' : 'Продажа вирт',
      status: 'pending',
    });
    setDeals((prev) => [created, ...prev]);

    const sellUrl = buildSellUrl(currentGame.name, currentGame.goldMode);
    openExternal(sellUrl);
  };

  // Auth submission handlers
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthGeneralError(null);
    setAuthNickError(null);
    setAuthPassError(null);

    const cleanNick = authNickname.trim();
    const cleanPass = authPassword;

    // Basic empty checks
    let hasEmpty = false;
    if (!cleanNick) {
      setAuthNickError('Введите никнейм');
      hasEmpty = true;
    }
    if (!cleanPass) {
      setAuthPassError('Введите пароль');
      hasEmpty = true;
    }
    if (hasEmpty) return;

    setAuthLoading(true);

    try {
      if (authTab === 'login') {
        // LOGIN FLOW
        const user = findUserByNickname(cleanNick);
        if (!user) {
          setAuthGeneralError('Неверный никнейм или пароль');
          setAuthLoading(false);
          return;
        }

        const passHash = await hashPassword(cleanPass);
        if (user.passwordHash !== passHash) {
          setAuthGeneralError('Неверный никнейм или пароль');
          setAuthLoading(false);
          return;
        }

        // Login successful
        setCurrentSession(user.nickname);
        setCurrentUser(user.nickname);
        if (!nickname) {
          setNickname(user.nickname);
        }
        setAuthPassword('');
        setActiveScreen('profile');
      } else {
        // REGISTER FLOW
        const nickValidation = validateNickname(cleanNick);
        if (!nickValidation.valid) {
          setAuthNickError(nickValidation.message || 'Некорректный никнейм');
          setAuthLoading(false);
          return;
        }

        if (findUserByNickname(cleanNick)) {
          setAuthNickError('Пользователь с таким никнеймом уже зарегистрирован');
          setAuthLoading(false);
          return;
        }

        const passValidation = validatePassword(cleanPass);
        if (!passValidation.valid) {
          setAuthPassError(passValidation.message || 'Пароль слишком простой');
          setAuthLoading(false);
          return;
        }

        const passHash = await hashPassword(cleanPass);
        const result = registerUser(cleanNick, passHash);
        if (!result.success) {
          setAuthGeneralError(result.error || 'Ошибка регистрации');
          setAuthLoading(false);
          return;
        }

        // Registration successful
        setCurrentSession(cleanNick);
        setCurrentUser(cleanNick);
        if (!nickname) {
          setNickname(cleanNick);
        }
        setAuthPassword('');
        setActiveScreen('profile');
      }
    } catch (err) {
      console.error('Auth error', err);
      setAuthGeneralError('Произошла непредвиденная ошибка');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    clearCurrentSession();
    setCurrentUser(null);
    setAuthNickname('');
    setAuthPassword('');
    setAuthGeneralError(null);
    setAuthNickError(null);
    setAuthPassError(null);
    setActiveScreen('home');
  };

  // Factual public store statistics (strictly real verified records, zero test data)
  const publicStoreStats = useMemo(
    () => computeStoreStats(publicReviews, true),
    [publicReviews]
  );

  // Загрузка реальных отзывов из публичной базы (локальные + Supabase по возможности).
  const loadReviews = async () => {
    setReviewsLoading(true);
    const localPublic = loadPublicReviews();

    try {
      const { data, error } = await db
        .from('reviews')
        .select('*')
        .eq('is_test', false)
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('Supabase fetch error:', error);
        setPublicReviews(localPublic);
      } else {
        const remoteReviews: ReviewItem[] = Array.isArray(data)
          ? (data as ReviewItem[]).map(normalizeReviewItem)
          : [];
        const merged = mergeReviews(localPublic, remoteReviews);
        setPublicReviews(merged);
      }
    } catch (err: any) {
      console.warn('Supabase network error:', err);
      setPublicReviews(localPublic);
    } finally {
      setReviewsLoading(false);
    }
  };

  useEffect(() => {
    loadReviews();
  }, []);

  const handleAddPublicReview = async (payload: {
    nickname: string;
    rating: number;
    game_name: string;
    user_type: ReviewCategory;
    deal_id: string;
    verification_status: 'verified' | 'unverified';
    moderation_status: 'approved' | 'pending' | 'rejected';
    amount: string;
    review_text: string;
  }) => {
    const saved = addPublicReview(payload);
    setPublicReviews((prev) => sortReviews([saved, ...prev]));

    try {
      const { error } = await db.from('reviews').insert([
        {
          nickname: saved.nickname,
          rating: saved.rating,
          game_name: saved.game_name,
          amount: saved.amount,
          review_text: saved.review_text,
          user_type: saved.user_type,
          deal_id: saved.deal_id,
          verification_status: saved.verification_status,
          moderation_status: saved.moderation_status,
          is_test: false,
        },
      ]);
      if (error) {
        console.warn('Supabase insert error (review saved locally):', error);
      }
    } catch (err: any) {
      console.warn('Supabase insert network error (review saved locally):', err);
    }
  };

  // Servers filtering
  const filteredServers = useMemo(() => {
    if (!serverSearch.trim()) return currentGame.servers;
    const query = serverSearch.trim().toLowerCase();
    return currentGame.servers.filter((s) => s.toLowerCase().includes(query));
  }, [currentGame.servers, serverSearch]);

  const isMarketDelivery = MARKET_DELIVERY_GAME_KEYS.includes(currentGame.key);
  const deliveryMethodLabel =
    deliveryMethod === 'market' ? 'Через рынок' : deliveryMethod === 'bank' ? 'Банком' : 'Трейдом';

  // Render discounts block
  const renderDiscounts = () => {
    if (currentGame.goldMode) {
      return (
        <div className="discounts">
          <div className="discounts-title">Тарифы и скидки (нажмите для выбора)</div>
          <div id="discountsList">
            <div className="discount-row" role="button" tabIndex={0} onClick={() => handleVirtualAmountChange('1')}>
              <span>1 голда</span>
              <span>0.55 ₽</span>
            </div>
            <div className="discount-row" role="button" tabIndex={0} onClick={() => handleVirtualAmountChange('100')}>
              <span>100 голды</span>
              <span>55 ₽</span>
            </div>
            <div className="discount-row" role="button" tabIndex={0} onClick={() => handleVirtualAmountChange('500')}>
              <span>500 голды</span>
              <span>275 ₽</span>
            </div>
            <div className="discount-row" role="button" tabIndex={0} onClick={() => handleVirtualAmountChange('1000')}>
              <span>1000 голды</span>
              <span>550 ₽</span>
            </div>
          </div>
        </div>
      );
    }

    const pricing = currentGame.pricing.slice().sort((a, b) => a.min - b.min);
    return (
      <div className="discounts">
        <div className="discounts-title">Тарифы и скидки (нажмите для выбора)</div>
        <div id="discountsList">
          {pricing.map((item, index) => {
            const label =
              index === 0
                ? pricing[index + 1]?.min
                  ? `до ${formatAmountValue(pricing[index + 1].min - 0.01)} кк`
                  : 'любой объём'
                : formatTierLabel(item.min, false);

            const clickAmount = item.min > 0 ? item.min.toString() : '5';

            return (
              <div
                key={item.min}
                className="discount-row"
                role="button"
                tabIndex={0}
                onClick={() => handleVirtualAmountChange(clickAmount)}
              >
                <span>{label}</span>
                <span>{item.rate} ₽ / 1кк</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Background Ambient Glowing Shapes */}
      <div className="ambient" aria-hidden="true">
        <span className="ambient-shape ambient-shape-one"></span>
        <span className="ambient-shape ambient-shape-two"></span>
        <span className="ambient-shape ambient-shape-three"></span>
      </div>

      <div className="container">
        {/* ========================================================
            SCREEN 1: HOME
        ======================================================== */}
        <div id="home" className={`screen ${activeScreen === 'home' ? 'active' : ''}`}>
          <div className="card home-card">
            <div className="brand-bar">
              <div className="brand">
                <span className="brand-mark" aria-hidden="true">
                  <svg viewBox="0 0 32 32" fill="none">
                    <circle cx="16" cy="16" r="14" fill="url(#p-bg)" fillOpacity="0.3" stroke="url(#p-stroke)" strokeWidth="1.5" />
                    <path d="M16 6C13 11 13 17 16 26M16 11C19 9 24 10 26 13M16 14C21 13 25 16 25 20M16 11C13 9 8 10 6 13M16 14C11 13 7 16 7 20" stroke="url(#p-stroke)" strokeWidth="1.8" strokeLinecap="round" />
                    <circle cx="16" cy="9.5" r="2" fill="#fbbf24" />
                    <defs>
                      <linearGradient id="p-bg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#0ea5e9" />
                        <stop offset="0.6" stopColor="#14b8a6" />
                        <stop offset="1" stopColor="#f59e0b" />
                      </linearGradient>
                      <linearGradient id="p-stroke" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#38bdf8" />
                        <stop offset="0.7" stopColor="#2dd4bf" />
                        <stop offset="1" stopColor="#fbbf24" />
                      </linearGradient>
                    </defs>
                  </svg>
                </span>
                <span className="brand-copy">
                  <strong>PayRadise</strong>
                  <small>Тропический оазис</small>
                </span>
              </div>
              <div className="brand-right">
                <span className="status-pill"><i></i> Онлайн</span>
                {currentUser ? (
                  <button
                    className="user-pill"
                    type="button"
                    onClick={() => setActiveScreen('profile')}
                    aria-label={`Профиль ${currentUser}`}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                    <span>{currentUser}</span>
                  </button>
                ) : (
                  <button
                    className="user-pill"
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthGeneralError(null);
                      setAuthNickError(null);
                      setAuthPassError(null);
                      setActiveScreen('auth');
                    }}
                    aria-label="Войти в аккаунт"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                      <polyline points="10 17 15 12 10 7" />
                      <line x1="15" y1="12" x2="3" y2="12" />
                    </svg>
                    <span>Войти</span>
                  </button>
                )}
              </div>
            </div>

            {/* Paradise Island Hero Feature Card */}
            <div className="paradise-hero-banner">
              <img
                src="/payradise_hero.jpg"
                onError={(e) => {
                  e.currentTarget.src = '/assets/aistudio/copy_AA6089D1-0C6D-457D-B8B0-B94296866C26_475ce249.jpeg';
                }}
                alt="PayRadise — Игровой Оазис"
                className="paradise-hero-img"
                loading="eager"
              />
            </div>

            {/* Tropical perks bar */}
            <div className="paradise-hero-perks-strip" aria-label="Преимущества PayRadise">
              <span className="perk-chip">⚡ 2–5 мин</span>
              <span className="perk-chip">💎 Лучший курс</span>
              <span className="perk-chip">🛡️ 100% гарантия</span>
            </div>

            <h1 className="title">Райский сервис.<br /><span className="paradise-gradient-text">Игровая валюта.</span></h1>
            <p className="subtitle">
              Выберите игру — моментальная доставка на райских условиях прямо в Telegram.
            </p>

            <div className="content-label">Выберите проект</div>
            <div className="stack">
              {/* Game 1: Black Russia */}
              <button
                className="btn btn-game btn-game-br"
                onClick={() => handleSelectGame('br')}
                aria-label="BLACK RUSSIA - Оформление заказа на игровую валюту"
              >
                <span className="game-left">
                  <span className="game-icon">
                    <img src="/black-russia.png" alt="BLACK RUSSIA" />
                  </span>
                  <span className="game-meta">
                    <span className="game-name">BLACK RUSSIA</span>
                    <span className="game-note">Вирты на всех 92 серверах</span>
                  </span>
                </span>
                <span className="game-arrow">›</span>
              </button>

              {/* Game 2: Matreshka RP */}
              <button
                className="btn btn-game btn-game-mat"
                onClick={() => handleSelectGame('mat')}
                aria-label="MATRESHKA RP - Оформление заказа на игровую валюту"
              >
                <span className="game-left">
                  <span className="game-icon">
                    <img src="/matreshka.png" alt="MATRESHKA RP" />
                  </span>
                  <span className="game-meta">
                    <span className="game-name">MATRESHKA RP</span>
                    <span className="game-note">Вирты на всех 34 серверах</span>
                  </span>
                </span>
                <span className="game-arrow">›</span>
              </button>

              {/* Game 3: GTA 5 RP */}
              <button
                className="btn btn-game btn-game-gta"
                onClick={() => handleSelectGame('gta')}
                aria-label="GTA 5 RP - Оформление заказа на игровую валюту"
              >
                <span className="game-left">
                  <span className="game-icon">
                    <img src="/gta5rp.png" alt="GTA 5 RP" />
                  </span>
                  <span className="game-meta">
                    <span className="game-name">GTA 5 RP</span>
                    <span className="game-note">Вирты на любом сервере GTA5RP</span>
                  </span>
                </span>
                <span className="game-arrow">›</span>
              </button>

              {/* Game 4: Standoff 2 */}
              <button
                className="btn btn-game btn-game-so2"
                onClick={() => handleSelectGame('so2')}
                aria-label="STANDOFF 2 - Оформление заказа на игровую валюту"
              >
                <span className="game-left">
                  <span className="game-icon">
                    <img src="/standoff.png" alt="STANDOFF 2" />
                  </span>
                  <span className="game-meta">
                    <span className="game-name">STANDOFF 2</span>
                    <span className="game-note">Голда с покрытием комиссии рынка</span>
                  </span>
                </span>
                <span className="game-arrow">›</span>
              </button>

              {/* Quick Info Grid */}
              <div className="quick-info-grid" aria-label="Информация о заказе">
                <button
                  className="quick-info-tile"
                  type="button"
                  onClick={() => setActiveScreen('orderGuide')}
                >
                  <span className="quick-info-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M8 4h8a2 2 0 0 1 2 2v14H6V6a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.8" />
                      <path d="M9 9h6M9 13h6M9 17h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  </span>
                  <span className="quick-info-title">Как заказать</span>
                </button>

                <button
                  className="quick-info-tile"
                  type="button"
                  onClick={() => setActiveScreen('deliveryInfo')}
                >
                  <span className="quick-info-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path d="M4 7h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" stroke="currentColor" strokeWidth="1.8" />
                      <path d="M4 10h16M8 15h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  </span>
                  <span className="quick-info-title">Доставка</span>
                </button>
              </div>

              {/* Reviews Banner Widget */}
              <button
                className="reviews-teaser-btn"
                type="button"
                onClick={() => setActiveScreen('reviews')}
              >
                <div className="reviews-teaser-left">
                  <div className="reviews-teaser-stars">
                    {publicStoreStats.overall.verifiedCount > 0
                      ? `★ ${publicStoreStats.overall.formattedRating}`
                      : '★ Отзывы'}
                  </div>
                  <span className="reviews-teaser-count">
                    Отзывы покупателей и продавцов ({publicStoreStats.overall.verifiedCount.toLocaleString('ru-RU')})
                  </span>
                </div>
                <span className="reviews-teaser-action">Читать ›</span>
              </button>

              {/* Secondary Navigation */}
              <div className="footer-links">
                <button className="footer-btn" onClick={() => openExternal(SUPPORT_URL)}>
                  💬 Поддержка
                </button>
                <button className="footer-btn" onClick={() => setActiveScreen('reviews')}>
                  ⭐ Отзывы
                </button>
                <button className="footer-btn" onClick={() => setActiveScreen('info')}>
                  🏝️ О сервисе
                </button>
              </div>
            </div>

            <div className="disclaimer">
              PayRadise — независимый сервис цифровых товаров. Названия проектов и логотипы используются исключительно для идентификации игр.
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 2: ACTIONS
        ======================================================== */}
        <div id="actions" className={`screen ${activeScreen === 'actions' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('home')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">Выбор действия</div>
                <h2 id="actionsTitle">{currentGame.name}</h2>
              </div>
            </div>

            <div className="badge-row">
              <div className="badge">
                Игра: <strong id="actionsGameBadge">{currentGame.name}</strong>
              </div>
            </div>

            <div className="stack">
              <button
                className={`btn center ${currentGame.goldMode ? 'btn-gold' : 'btn-primary'}`}
                onClick={handleOpenBuyFlow}
                aria-label={currentGame.actionBuyText}
              >
                <span>{currentGame.goldMode ? '🪙' : '⚡'}</span>
                <span>{currentGame.actionBuyText}</span>
              </button>
              <button
                className="btn btn-sell"
                onClick={handleSellClick}
                aria-label={currentGame.actionSellText}
              >
                <span>💰</span>
                <span>{currentGame.actionSellText}</span>
              </button>
            </div>

            <div className="security-footer">
              <span className="security-footer-icon" aria-hidden="true">🛡️</span>
              <div>
                <div className="security-footer-title">Безопасность и защита аккаунта</div>
                <div className="security-footer-text">
                  Наши специалисты передают валюту по проверенным игровым механикам, обеспечивая максимальную конфиденциальность и сводя риск блокировки к минимуму.
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 3: SERVERS
        ======================================================== */}
        <div id="servers" className={`screen ${activeScreen === 'servers' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('actions')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">{currentGame.buyTitle}</div>
                <h2>{currentGame.autoSelectServer ? 'Подтверждение товара' : 'Выбор сервера'}</h2>
              </div>
            </div>

            <div className="badge-row">
              <div className="badge">
                Игра: <strong id="serversGameBadge">{currentGame.name}</strong>
              </div>
            </div>

            <input
              id="serverSearch"
              className="search-box"
              placeholder="Поиск сервера..."
              value={serverSearch}
              onChange={(e) => setServerSearch(e.target.value)}
              enterKeyHint="search"
              autoComplete="off"
            />
            <div id="serversContainer" className="servers-wrapper">
              {filteredServers.length === 0 ? (
                <div className="empty-state">Ничего не найдено по этому запросу.</div>
              ) : (
                filteredServers.map((name) => (
                  <button
                    key={name}
                    className="btn server-btn"
                    onClick={() => handleSelectServer(name)}
                  >
                    <span>{name}</span>
                    <small>Нажми, чтобы перейти к оформлению</small>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 4: BUY FORM
        ======================================================== */}
        <div id="buy" className={`screen ${activeScreen === 'buy' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button
                className="back-btn"
                onClick={() => {
                  if (currentGame.autoSelectServer) {
                    setActiveScreen('actions');
                  } else {
                    setActiveScreen('servers');
                  }
                }}
                aria-label="Назад"
              >
                ←
              </button>
              <div>
                <div className="section-title">Оформление заказа</div>
                <h2>{currentGame.buyTitle}</h2>
              </div>
            </div>

            <div className="selected-box">
              <div className="selected-row">
                <span>Игра</span>
                <strong id="buyGameName">{currentGame.name}</strong>
              </div>
              <div className="selected-row">
                <span>{currentGame.autoSelectServer ? 'Товар' : 'Сервер'}</span>
                <strong id="buyServerName">{selectedServer || '—'}</strong>
              </div>
              <div className="selected-row">
                <span>Получение</span>
                <strong id="buyDeliveryMethodText">{deliveryMethodLabel}</strong>
              </div>
            </div>

            <input
              id="nickname"
              className="field"
              placeholder="Введите игровой ник"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              enterKeyHint="done"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck="false"
            />

            <div className="delivery-box">
              <div className="section-title">Способ получения</div>
              {isMarketDelivery ? (
                <>
                  <div className="delivery-toggle">
                    <button type="button" className="delivery-option active">
                      Через рынок (продажа скина)
                    </button>
                  </div>
                  <div id="deliveryHint" className="delivery-hint">
                    Голда в Standoff 2 выдаётся через Торговую площадку. После оплаты вы выставляете любой скин на продажу за сумму заказа (минимальная цена — 0.03 G), а продавец выкупает его с полным покрытием 20% комиссии рынка — вы получаете ровно указанное количество голды!
                  </div>
                </>
              ) : (
                <>
                  <div className="delivery-toggle">
                    <button
                      type="button"
                      id="deliveryTradeBtn"
                      className={`delivery-option ${deliveryMethod === 'trade' ? 'active' : ''}`}
                      onClick={() => {
                        setDeliveryMethod('trade');
                        setBankAccount('');
                      }}
                    >
                      Получить трейдом
                    </button>
                    <button
                      type="button"
                      id="deliveryBankBtn"
                      className={`delivery-option ${deliveryMethod === 'bank' ? 'active' : ''}`}
                      onClick={() => setDeliveryMethod('bank')}
                    >
                      Получить банком
                    </button>
                  </div>

                  <input
                    id="bankAccount"
                    className={`field delivery-extra ${deliveryMethod === 'bank' ? 'show' : ''}`}
                    type="text"
                    inputMode="numeric"
                    placeholder="Номер банковского счёта"
                    value={bankAccount}
                    onChange={(e) => setBankAccount(e.target.value.replace(/[^\d]/g, ''))}
                    enterKeyHint="done"
                    autoComplete="off"
                  />

                  <div id="deliveryHint" className="delivery-hint">
                    {deliveryMethod === 'bank'
                      ? 'Для выдачи банком укажи номер игрового банковского счёта.'
                      : 'Выдача будет отмечена как трейд.'}
                  </div>
                </>
              )}
            </div>

            <input
              id="promoInput"
              className="field"
              placeholder="Промокод (необязательно)"
              value={promoCode}
              onChange={(e) => handlePromoChange(e.target.value)}
              enterKeyHint="done"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck="false"
            />
            <div
              id="promoStatus"
              className={`helper-text ${promoStatus?.type || ''}`}
            >
              {promoStatus?.text || ''}
            </div>

            <div className="grid-2">
              <div className="input-group">
                <label htmlFor="virtualAmount">{currentGame.amountLabel}</label>
                <input
                  id="virtualAmount"
                  className="field"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={currentGame.amountPlaceholder}
                  value={virtualAmountStr}
                  onChange={(e) => handleVirtualAmountChange(e.target.value)}
                  enterKeyHint="done"
                  autoComplete="off"
                />
              </div>
              <div className="input-group">
                <label htmlFor="moneyAmount">Сумма оплаты (₽)</label>
                <input
                  id="moneyAmount"
                  className="field"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="Например, 450"
                  value={moneyAmountStr}
                  onChange={(e) => handleMoneyAmountChange(e.target.value)}
                  enterKeyHint="done"
                  autoComplete="off"
                />
              </div>
            </div>

            {renderDiscounts()}

            <div className="summary-box">
              <div className="summary-row">
                <span>Курс</span>
                <strong id="rateText">
                  {calculation.virtualAmount > 0
                    ? `${calculation.rate} ${currentGame.rateSuffix}`
                    : '—'}
                </strong>
              </div>
              <div className="summary-row">
                <span>Сумма без промокода</span>
                <strong id="subtotalText">{formatMoney(calculation.subtotal)}</strong>
              </div>
              <div className="summary-row">
                <span>Скидка по промокоду</span>
                <strong id="promoDiscountText">{formatMoney(calculation.promoDiscount)}</strong>
              </div>
              <div className="summary-row total">
                <span>К оплате</span>
                <strong id="totalText">{formatMoney(calculation.total)}</strong>
              </div>
            </div>

            {buyError && (
              <div
                className="field-error"
                style={{
                  marginBottom: 12,
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: 'rgba(244, 63, 94, 0.15)',
                  border: '1px solid rgba(244, 63, 94, 0.4)',
                  color: '#fda4af',
                  fontSize: 13,
                  fontWeight: 600,
                  textAlign: 'center',
                }}
              >
                {buyError}
              </div>
            )}

            <button
              className={`btn center ${currentGame.goldMode ? 'btn-gold' : 'btn-primary'}`}
              onClick={handleBuySubmit}
              aria-label={currentGame.buySubmitText}
            >
              <span>{currentGame.goldMode ? '🪙' : '⚡'}</span>
              <span>{currentGame.buySubmitText}</span>
            </button>

            <div className="security-footer" style={{ marginTop: 12 }}>
              <span className="security-footer-icon" aria-hidden="true">🛡️</span>
              <div>
                <div className="security-footer-title">Гарантия безопасности сделки</div>
                <div className="security-footer-text">
                  Каждый перевод валюты выполняется по проверенным игровым алгоритмам. Наши специалисты делают всё, чтобы сделка прошла максимально безопасно, сводя риск блокировки к минимуму.
                </div>
              </div>
            </div>

            <div className="footer" style={{ marginTop: 10 }}>
              {currentGame.goldMode
                ? 'Можно ввести количество голды или сумму в рублях — второе поле пересчитается автоматически.'
                : 'Можно ввести либо количество виртов, либо сумму в рублях — второе поле пересчитается автоматически.'}
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 5: HOW TO ORDER GUIDE
        ======================================================== */}
        <div id="orderGuide" className={`screen ${activeScreen === 'orderGuide' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('home')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">Информация</div>
                <h2>Как проходит заказ</h2>
              </div>
            </div>

            <div className="info-box">
              <div className="info-box-title">Порядок оформления</div>
              <div className="info-box-text">
                Выберите игру, сервер, количество игровой валюты и способ получения. После оформления заказ передаётся в обработку, а данные проверяются менеджером.
              </div>
            </div>

            <div className="info-box">
              <div className="info-box-title">Что нужно указать</div>
              <div className="info-box-text">
                Для оформления потребуются игровой ник, выбранный сервер, объём заказа и способ получения: трейдом или через игровой банк, если такой способ доступен.
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 6: DELIVERY INFO
        ======================================================== */}
        <div id="deliveryInfo" className={`screen ${activeScreen === 'deliveryInfo' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('home')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">Информация</div>
                <h2>Оплата и доставка</h2>
              </div>
            </div>

            <div className="info-box">
              <div className="info-box-title">Цифровой товар</div>
              <div className="info-box-text">
                Товар является цифровым. Физическая доставка не осуществляется. Передача выполняется внутри выбранной игры на указанном сервере.
              </div>
            </div>

            <div className="info-box">
              <div className="info-box-title">Способ получения</div>
              <div className="info-box-text">
                Доступные способы получения: трейдом или через игровой банк, если такой способ предусмотрен для выбранной игры и сервера.
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 7: ABOUT SERVICE
        ======================================================== */}
        <div id="info" className={`screen ${activeScreen === 'info' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('home')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">О сервисе</div>
                <h2>Информация</h2>
              </div>
            </div>

            <div className="info-box">
              <div className="info-box-title">О сервисе</div>
              <div className="info-box-text">
                Через mini-app можно оформить заказ на цифровые игровые товары и услуги.
                Подробные условия использования сервиса размещены в разделах ниже.
              </div>
            </div>

            <div className="stack">
              <button className="btn btn-secondary" onClick={() => setActiveScreen('privacy')}>
                Политика конфиденциальности
              </button>
              <button className="btn btn-secondary" onClick={() => setActiveScreen('agreement')}>
                Пользовательское соглашение
              </button>
              <button className="btn btn-secondary" onClick={() => openExternal(SUPPORT_URL)}>
                Поддержка
              </button>
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 8: PRIVACY POLICY
        ======================================================== */}
        <div id="privacy" className={`screen ${activeScreen === 'privacy' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('info')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">О сервисе</div>
                <h2>Политика конфиденциальности</h2>
              </div>
            </div>

            <div className="legal-text">
{`Политика конфиденциальности

1. Общие положения
Настоящая политика конфиденциальности определяет порядок обработки информации пользователей сервиса t.me/PayRadise_bot и mini-app.

2. Какие данные могут использоваться
- Telegram username и технические данные Telegram;
- игровой ник;
- выбранная игра, сервер, объём заказа;
- промокод;
- способ получения заказа;
- номер игрового банковского счёта, если выбран способ получения банком.

3. Для чего используются данные
- оформление и обработка заказа;
- связь с пользователем;
- предоставление поддержки;
- улучшение работы сервиса;
- предотвращение злоупотреблений.

4. Передача третьим лицам
Данные могут передаваться только в объёме, необходимом для обработки платежей, исполнения требований законодательства или защиты сервиса.

5. Контакты
По вопросам обработки данных: @PayRadiseSupport`}
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 9: USER AGREEMENT
        ======================================================== */}
        <div id="agreement" className={`screen ${activeScreen === 'agreement' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('info')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">О сервисе</div>
                <h2>Пользовательское соглашение</h2>
              </div>
            </div>

            <div className="legal-text">
{`Пользовательское соглашение

1. Общие положения
Сервис t.me/PayRadise_bot и mini-app предоставляет возможность оформления заказов на цифровые игровые товары и услуги.

2. Обязанности пользователя
Пользователь обязуется:
- указывать корректные данные при оформлении заказа;
- проверять игру, сервер, ник и параметры заказа;
- не использовать сервис в противоправных целях;
- не нарушать работу сервиса.

3. Порядок оформления заказа
Пользователь самостоятельно оформляет заказ через интерфейс mini-app. Заказ передаётся в обработку после подтверждения и/или оплаты.

4. Ответственность
Сервис не несёт ответственности за ошибки пользователя в нике, сервере, способе получения или иных параметрах заказа.

5. Ограничение ответственности
Сервис не отвечает за технические сбои Telegram, платёжных систем, игровых платформ и иных внешних сервисов.

6. Поддержка
По всем вопросам: @PayRadiseSupport`}
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 10: AUTH (LOGIN & REGISTRATION)
        ======================================================== */}
        <div id="auth" className={`screen ${activeScreen === 'auth' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('home')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">Личный кабинет</div>
                <h2>{authTab === 'login' ? 'Вход' : 'Регистрация'}</h2>
              </div>
            </div>

            {/* Auth Mode Tabs */}
            <div className="auth-tabs" role="tablist">
              <button
                type="button"
                className={`auth-tab ${authTab === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setAuthTab('login');
                  setAuthGeneralError(null);
                  setAuthNickError(null);
                  setAuthPassError(null);
                }}
                role="tab"
                aria-selected={authTab === 'login'}
              >
                Вход
              </button>
              <button
                type="button"
                className={`auth-tab ${authTab === 'register' ? 'active' : ''}`}
                onClick={() => {
                  setAuthTab('register');
                  setAuthGeneralError(null);
                  setAuthNickError(null);
                  setAuthPassError(null);
                }}
                role="tab"
                aria-selected={authTab === 'register'}
              >
                Регистрация
              </button>
            </div>

            {authGeneralError && (
              <div className="field-error" style={{ marginBottom: 14 }}>
                {authGeneralError}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} noValidate>
              <div className="input-group">
                <label htmlFor="authNickname">Никнейм</label>
                <input
                  id="authNickname"
                  className="field"
                  type="text"
                  placeholder="Ваш никнейм"
                  value={authNickname}
                  onChange={(e) => {
                    setAuthNickname(e.target.value);
                    if (authNickError) setAuthNickError(null);
                    if (authGeneralError) setAuthGeneralError(null);
                  }}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck="false"
                />
                {authNickError && <div className="field-error">{authNickError}</div>}
              </div>

              <div className="input-group">
                <label htmlFor="authPassword">Пароль</label>
                <input
                  id="authPassword"
                  className="field"
                  type="password"
                  placeholder="Введите пароль"
                  value={authPassword}
                  onChange={(e) => {
                    setAuthPassword(e.target.value);
                    if (authPassError) setAuthPassError(null);
                    if (authGeneralError) setAuthGeneralError(null);
                  }}
                  autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
                />
                {authPassError && <div className="field-error">{authPassError}</div>}
                {authTab === 'register' && (
                  <div className="auth-requirements">
                    <div className="auth-requirements-title">Требования к паролю:</div>
                    <div className="auth-req-grid">
                      <div className={`auth-req-item ${authPassword.length >= 8 ? 'met' : ''}`}>
                        <span className="auth-req-dot" />
                        <span>От 8 символов</span>
                      </div>
                      <div
                        className={`auth-req-item ${
                          /[a-zа-яё]/.test(authPassword) && /[A-ZА-ЯЁ]/.test(authPassword) ? 'met' : ''
                        }`}
                      >
                        <span className="auth-req-dot" />
                        <span>A-z буквы</span>
                      </div>
                      <div className={`auth-req-item ${/[0-9]/.test(authPassword) ? 'met' : ''}`}>
                        <span className="auth-req-dot" />
                        <span>Цифры 0-9</span>
                      </div>
                      <div
                        className={`auth-req-item ${
                          /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(authPassword) ? 'met' : ''
                        }`}
                      >
                        <span className="auth-req-dot" />
                        <span>Спецсимволы</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                className="btn btn-primary center"
                disabled={authLoading}
                style={{ marginTop: 4 }}
              >
                {authLoading
                  ? 'Подождите...'
                  : authTab === 'login'
                  ? 'ВОЙТИ'
                  : 'ЗАРЕГИСТРИРОВАТЬСЯ'}
              </button>
            </form>

            <div className="auth-switch">
              {authTab === 'login' ? (
                <>
                  <span>Нет аккаунта?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('register');
                      setAuthGeneralError(null);
                      setAuthNickError(null);
                      setAuthPassError(null);
                    }}
                  >
                    Зарегистрироваться
                  </button>
                </>
              ) : (
                <>
                  <span>Уже есть аккаунт?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthGeneralError(null);
                      setAuthNickError(null);
                      setAuthPassError(null);
                    }}
                  >
                    Войти
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 11: USER PROFILE
        ======================================================== */}
        <div id="profile" className={`screen ${activeScreen === 'profile' ? 'active' : ''}`}>
          <div className="card">
            <div className="topbar">
              <button className="back-btn" onClick={() => setActiveScreen('home')} aria-label="Назад">
                ←
              </button>
              <div>
                <div className="section-title">Личный кабинет</div>
                <h2>Профиль</h2>
              </div>
            </div>

            <div className="profile-card">
              <div className="profile-avatar" aria-hidden="true">
                {(currentUser || 'P').charAt(0).toUpperCase()}
              </div>
              <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>
                {currentUser}
              </h3>
              <span className="badge" style={{ margin: '0 0 12px' }}>
                Статус: <strong>Авторизован</strong>
              </span>
              <p style={{ color: 'var(--text-secondary)', fontSize: 12, lineHeight: 1.45, maxWidth: 300 }}>
                Данные аккаунта сохранены на этом устройстве. Вы можете продолжить оформление заказов под этим никнеймом.
              </p>
            </div>

            <div className="profile-deals-box">
              <div className="profile-deals-title">
                Мои сделки ({getDealsForUser(currentUser, deals).length})
              </div>
              {getDealsForUser(currentUser, deals).length === 0 ? (
                <div className="profile-deals-empty">
                  У вас пока нет оформленных сделок. После покупки или продажи валюты здесь появится ID сделки для публикации подтверждённого отзыва.
                </div>
              ) : (
                <div className="profile-deals-list">
                  {getDealsForUser(currentUser, deals)
                    .slice(0, 6)
                    .map((d) => (
                      <div key={d.deal_id} className="profile-deal-row">
                        <div>
                          <div className="profile-deal-id">
                            {d.deal_id} · {d.user_type === 'buyer' ? 'Покупка' : 'Продажа'}
                          </div>
                          <div className="profile-deal-meta">
                            {d.game_name} · {d.amount} ·{' '}
                            <span className={d.status === 'completed' ? 'deal-ok' : 'deal-wait'}>
                              {d.status === 'completed' ? '✓ Завершена' : 'Ожидает подтверждения'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="profile-deal-review-btn"
                          onClick={() => {
                            setPrefilledDealId(d.deal_id);
                            setActiveScreen('reviews');
                          }}
                        >
                          Отзыв
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="stack">
              <button
                type="button"
                className="btn btn-primary center"
                onClick={() => setActiveScreen('home')}
              >
                К ВЫБОРУ ИГР
              </button>
              <button
                type="button"
                className="btn btn-secondary center"
                onClick={() => setActiveScreen('reviews')}
              >
                ОТЗЫВЫ О СЕРВИСЕ
              </button>
              <button
                type="button"
                className="btn btn-danger center"
                onClick={handleLogout}
              >
                ВЫЙТИ ИЗ АККАУНТА
              </button>
            </div>
          </div>
        </div>

        {/* ========================================================
            SCREEN 12: DUAL-CATEGORY VERIFIED REVIEWS
        ======================================================== */}
        <ReviewsScreen
          isActive={activeScreen === 'reviews'}
          currentUser={currentUser}
          reviews={publicReviews}
          deals={deals}
          reviewsLoading={reviewsLoading}
          prefilledDealId={prefilledDealId}
          onClearPrefilledDeal={() => setPrefilledDealId(null)}
          onBackHome={() => setActiveScreen('home')}
          onRequireAuth={() => {
            setAuthTab('login');
            setActiveScreen('auth');
          }}
          onAddPublicReview={handleAddPublicReview}
        />
      </div>

    </>
  );
}
