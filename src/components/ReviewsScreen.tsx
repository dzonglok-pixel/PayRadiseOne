/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import type { ReviewCategory, ReviewItem } from '../utils/supabase.ts';
import type { DealRecord } from '../utils/deals.ts';
import { verifyDealForReview } from '../utils/deals.ts';
import {
  ALLOWED_REVIEW_GAMES,
  computeStoreStats,
  filterAndSortReviews,
  formatReviewAmountDisplay,
  type AdminReplyFilter,
  type ReviewSortOption,
} from '../utils/reviews.ts';

interface ReviewsScreenProps {
  isActive: boolean;
  currentUser: string | null;
  reviews: ReviewItem[];
  deals: DealRecord[];
  reviewsLoading: boolean;
  prefilledDealId?: string | null;
  onClearPrefilledDeal?: () => void;
  onBackHome: () => void;
  onRequireAuth: () => void;
  onAddPublicReview: (payload: {
    nickname: string;
    rating: number;
    game_name: string;
    user_type: ReviewCategory;
    deal_id: string;
    verification_status: 'verified' | 'unverified';
    moderation_status: 'approved' | 'pending' | 'rejected';
    amount: string;
    review_text: string;
  }) => Promise<void>;
}

const PAGE_SIZE = 20;

export const ReviewsScreen: React.FC<ReviewsScreenProps> = ({
  isActive,
  currentUser,
  reviews,
  deals,
  reviewsLoading,
  prefilledDealId,
  onClearPrefilledDeal,
  onBackHome,
  onRequireAuth,
  onAddPublicReview,
}) => {
  // Two independent categories: ПОКУПАТЕЛИ / ПРОДАВЦЫ
  const [activeCategory, setActiveCategory] = useState<ReviewCategory>('buyer');

  // Filters & Sorting
  const [gameFilter, setGameFilter] = useState<string>('ALL');
  const [starFilter, setStarFilter] = useState<number | 'ALL'>('ALL');
  const [replyFilter, setReplyFilter] = useState<AdminReplyFilter>('all');
  const [sortBy, setSortBy] = useState<ReviewSortOption>('newest');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  // Deal-linked Review Form State
  const [showReviewForm, setShowReviewForm] = useState<boolean>(false);
  const [formUserType, setFormUserType] = useState<ReviewCategory>('buyer');
  const [formGame, setFormGame] = useState<string>('BLACK RUSSIA');
  const [formDealId, setFormDealId] = useState<string>('');
  const [formRating, setFormRating] = useState<number>(5);
  const [formAmount, setFormAmount] = useState<string>('');
  const [formText, setFormText] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  React.useEffect(() => {
    if (prefilledDealId) {
      const matched = deals.find((d) => d.deal_id === prefilledDealId);
      if (matched) {
        setFormUserType(matched.user_type);
        setActiveCategory(matched.user_type);
        setFormGame(matched.game_name);
        setFormDealId(matched.deal_id);
        setFormAmount(matched.amount || '');
        setShowReviewForm(true);
      }
      onClearPrefilledDeal?.();
    }
  }, [prefilledDealId, deals, onClearPrefilledDeal]);

  // Store & Category statistics (verified & approved reviews)
  const stats = useMemo(() => computeStoreStats(reviews, true), [reviews]);
  const activeCategoryStats = activeCategory === 'buyer' ? stats.buyer : stats.seller;

  // Filtered and sorted reviews for active category
  const filteredReviews = useMemo(() => {
    return filterAndSortReviews(reviews, {
      userType: activeCategory,
      game: gameFilter,
      starRating: starFilter,
      dateRange: 'all',
      adminReply: replyFilter,
      sortBy,
    });
  }, [reviews, activeCategory, gameFilter, starFilter, replyFilter, sortBy]);

  const displayedReviews = useMemo(
    () => filteredReviews.slice(0, visibleCount),
    [filteredReviews, visibleCount]
  );

  // User's own deals for quick selection in Review Form
  const userDeals = useMemo(() => {
    if (!currentUser) return [];
    const lower = currentUser.trim().toLowerCase();
    return deals.filter((d) => d.nickname.trim().toLowerCase() === lower);
  }, [deals, currentUser]);

  const hasActiveFilters =
    gameFilter !== 'ALL' ||
    starFilter !== 'ALL' ||
    replyFilter !== 'all' ||
    sortBy !== 'newest';

  const resetFilters = () => {
    setGameFilter('ALL');
    setStarFilter('ALL');
    setReplyFilter('all');
    setSortBy('newest');
    setVisibleCount(PAGE_SIZE);
  };

  const handleSwitchCategory = (cat: ReviewCategory) => {
    setActiveCategory(cat);
    setFormUserType(cat);
    setVisibleCount(PAGE_SIZE);
  };

  const handleToggleForm = () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setFormUserType(activeCategory);
    setFormError(null);
    setFormSuccess(null);
    setShowReviewForm((prev) => !prev);
  };

  const handleSelectUserDeal = (deal: DealRecord) => {
    setFormDealId(deal.deal_id);
    setFormUserType(deal.user_type);
    setFormGame(deal.game_name);
    setFormAmount(deal.amount);
    setFormError(null);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!currentUser) {
      setFormError('Для публикации отзыва необходимо войти в аккаунт');
      return;
    }

    if (!formText.trim() || formText.trim().length < 5) {
      setFormError('Напишите подробный текст отзыва (минимум 5 символов)');
      return;
    }

    const verification = verifyDealForReview({
      dealId: formDealId,
      userType: formUserType,
      gameName: formGame,
      existingReviews: reviews,
      deals,
    });

    if (!verification.valid) {
      setFormError(verification.error || 'Не удалось проверить сделку');
      return;
    }

    setSubmitting(true);
    try {
      await onAddPublicReview({
        nickname: currentUser,
        rating: formRating,
        game_name: formGame,
        user_type: formUserType,
        deal_id: formDealId.trim().toUpperCase(),
        verification_status: 'verified',
        moderation_status: 'approved',
        amount: formAmount.trim() || verification.deal?.amount || 'Сделка завершена',
        review_text: formText.trim(),
      });

      setActiveCategory(formUserType);
      setFormDealId('');
      setFormAmount('');
      setFormText('');
      setShowReviewForm(false);
      setFormSuccess('Подтверждённый отзыв опубликован и учтён в рейтинге!');
    } finally {
      setSubmitting(false);
    }
  };

  const renderStarsRow = (rating: number) => (
    <div className="review-stars" aria-label={`Оценка: ${rating} из 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          className={`review-star ${star <= rating ? '' : 'empty'}`}
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill={star <= rating ? 'currentColor' : 'rgba(255,255,255,0.16)'}
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      ))}
    </div>
  );

  return (
    <div id="reviews" className={`screen ${isActive ? 'active' : ''}`}>
      <div className="card">
        {/* Topbar */}
        <div className="topbar">
          <button className="back-btn" type="button" onClick={onBackHome} aria-label="Назад">
            ←
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="section-title">Отзывы клиентов</div>
            <h2>Отзывы PayRadise</h2>
          </div>
          <button
            type="button"
            className="btn-inline-action"
            onClick={handleToggleForm}
          >
            {showReviewForm ? 'Закрыть' : '+ Отзыв'}
          </button>
        </div>

        {/* Overall Store Statistics Strip */}
        <div className="store-overview-card">
          <div className="store-overview-main">
            <div>
              <div className="store-overview-label">Общий рейтинг магазина</div>
              <div className="store-overview-score-row">
                <span className="reviews-stat-score">
                  {stats.overall.verifiedCount > 0 ? stats.overall.formattedRating : '0,0'}
                </span>
                <div>
                  {renderStarsRow(Math.round(stats.overall.averageRounded || 0))}
                  <div className="store-overview-sub">
                    Подтверждённых отзывов: <strong>{stats.overall.verifiedCount.toLocaleString('ru-RU')}</strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="store-star-chips">
              <span className="star-chip">5 ★ — {stats.overall.stars[5].toLocaleString('ru-RU')}</span>
              <span className="star-chip">4 ★ — {stats.overall.stars[4].toLocaleString('ru-RU')}</span>
              <span className="star-chip">3 ★ — {stats.overall.stars[3].toLocaleString('ru-RU')}</span>
            </div>
          </div>

          <div className="store-split-row">
            <span>
              Покупатели: <strong>{stats.buyer.verifiedCount.toLocaleString('ru-RU')}</strong> (★{' '}
              {stats.buyer.verifiedCount > 0 ? stats.buyer.formattedRating : '0,0'})
            </span>
            <span>
              Продавцы: <strong>{stats.seller.verifiedCount.toLocaleString('ru-RU')}</strong> (★{' '}
              {stats.seller.verifiedCount > 0 ? stats.seller.formattedRating : '0,0'})
            </span>
          </div>
        </div>

        {/* Two Independent Category Switchers: ПОКУПАТЕЛИ / ПРОДАВЦЫ */}
        <div className="category-switcher" role="tablist" aria-label="Категории отзывов">
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'buyer'}
            className={`category-tab ${activeCategory === 'buyer' ? 'active' : ''}`}
            onClick={() => handleSwitchCategory('buyer')}
          >
            <span className="category-tab-title">ПОКУПАТЕЛИ</span>
            <span className="category-tab-count">
              {stats.buyer.verifiedCount.toLocaleString('ru-RU')}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'seller'}
            className={`category-tab ${activeCategory === 'seller' ? 'active seller' : ''}`}
            onClick={() => handleSwitchCategory('seller')}
          >
            <span className="category-tab-title">ПРОДАВЦЫ</span>
            <span className="category-tab-count">
              {stats.seller.verifiedCount.toLocaleString('ru-RU')}
            </span>
          </button>
        </div>

        {/* Active Category Detailed Stats + Horizontal Distribution Bars */}
        <div className="category-stats-card">
          <div className="category-stats-top">
            <div>
              <div className="category-stats-heading">
                {activeCategory === 'buyer' ? 'Статистика покупателей' : 'Статистика продавцов'}
              </div>
              <div className="category-stats-value-row">
                <span className="category-big-rating">
                  {activeCategoryStats.verifiedCount > 0 ? activeCategoryStats.formattedRating : '0,0'}
                </span>
                <span className="category-stats-meta">
                  из 5,0 · <strong>{activeCategoryStats.verifiedCount.toLocaleString('ru-RU')}</strong>{' '}
                  подтвержд.
                </span>
              </div>
            </div>
          </div>

          <div className="rating-bars-list" aria-label="Распределение оценок">
            {activeCategoryStats.distribution.map((row) => (
              <div key={row.stars} className="rating-bar-row">
                <span className="rating-bar-label">{row.stars} ★</span>
                <div className="rating-bar-track">
                  <div
                    className={`rating-bar-fill ${row.stars <= 3 ? 'warn' : ''}`}
                    style={{ width: `${row.percent}%` }}
                  />
                </div>
                <span className="rating-bar-count">
                  {row.count.toLocaleString('ru-RU')} ({row.percent}%)
                </span>
              </div>
            ))}
          </div>

          {/* 4-Game Breakdown for Active Category */}
          <div className="game-stats-grid" aria-label="Статистика по играм">
            {activeCategoryStats.byGame.map((g) => (
              <button
                key={g.game_name}
                type="button"
                className={`game-stat-chip ${gameFilter === g.game_name ? 'active' : ''}`}
                onClick={() => {
                  setGameFilter((prev) => (prev === g.game_name ? 'ALL' : g.game_name));
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                <span className="game-stat-name">{g.game_name}</span>
                <span className="game-stat-vals">
                  {g.count.toLocaleString('ru-RU')} · ★ {g.count > 0 ? g.formattedRating : '0,0'}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Success Banner */}
        {formSuccess && <div className="form-success-banner">{formSuccess}</div>}

        {/* Submit Deal-Linked Review Form */}
        {showReviewForm && (
          <form className="review-form-card" onSubmit={handleSubmitReview}>
            <div className="review-form-header">
              <strong>Оставить отзыв по сделке</strong>
              <span>
                Автор: <strong>{currentUser}</strong>
              </span>
            </div>

            {formError && <div className="form-error-banner">{formError}</div>}

            <div className="field-group">
              <label className="field-label">Категория</label>
              <div className="delivery-options">
                <button
                  type="button"
                  className={`delivery-option ${formUserType === 'buyer' ? 'active' : ''}`}
                  onClick={() => setFormUserType('buyer')}
                >
                  Покупатель
                </button>
                <button
                  type="button"
                  className={`delivery-option ${formUserType === 'seller' ? 'active' : ''}`}
                  onClick={() => setFormUserType('seller')}
                >
                  Продавец
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="reviewGameSelect">
                Игра
              </label>
              <select
                id="reviewGameSelect"
                className="field"
                value={formGame}
                onChange={(e) => setFormGame(e.target.value)}
              >
                {ALLOWED_REVIEW_GAMES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            {userDeals.length > 0 && (
              <div className="field-group">
                <span className="field-label">Ваши сделки (нажмите для выбора)</span>
                <div className="user-deals-chips">
                  {userDeals.slice(0, 5).map((deal) => (
                    <button
                      key={deal.deal_id}
                      type="button"
                      className={`deal-pick-chip ${formDealId.toUpperCase() === deal.deal_id ? 'active' : ''}`}
                      onClick={() => handleSelectUserDeal(deal)}
                    >
                      <span>{deal.deal_id}</span>
                      <small>{deal.game_name}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="field-group">
              <label className="field-label" htmlFor="reviewDealId">
                ID сделки
              </label>
              <input
                id="reviewDealId"
                type="text"
                className="field"
                placeholder="Например: PR-BUY-1A2B или PR-SELL-3C4D"
                value={formDealId}
                onChange={(e) => setFormDealId(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Оценка ({formRating} из 5)</label>
              <div className="rating-select">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={`rating-star-btn ${star <= formRating ? 'active' : ''}`}
                    onClick={() => setFormRating(star)}
                    aria-label={`Оценка ${star}`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="reviewAmountInput">
                Объём / сумма сделки
              </label>
              <input
                id="reviewAmountInput"
                type="text"
                className="field"
                placeholder="Например: 10 кк · 500 ₽"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="reviewTextArea">
                Текст отзыва
              </label>
              <textarea
                id="reviewTextArea"
                className="field"
                rows={3}
                placeholder="Поделитесь впечатлениями о сделке в PayRadise..."
                value={formText}
                onChange={(e) => setFormText(e.target.value)}
                style={{ minHeight: 86, resize: 'vertical' }}
              />
            </div>

            <div className="reviews-pagination-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowReviewForm(false)}
                disabled={submitting}
              >
                Отмена
              </button>
              <button
                type="submit"
                className="btn btn-primary center"
                disabled={submitting}
              >
                {submitting ? 'Отправка...' : 'Опубликовать отзыв'}
              </button>
            </div>
          </form>
        )}

        {/* Joint Filters & Sorting Controls */}
        <div className="reviews-filters-panel">
          <div className="reviews-filter-bar" role="tablist" aria-label="Фильтр по играм">
            <button
              type="button"
              className={`reviews-filter-pill ${gameFilter === 'ALL' ? 'active' : ''}`}
              onClick={() => {
                setGameFilter('ALL');
                setVisibleCount(PAGE_SIZE);
              }}
            >
              Все игры ({activeCategoryStats.totalCount.toLocaleString('ru-RU')})
            </button>
            {ALLOWED_REVIEW_GAMES.map((game) => (
              <button
                key={game}
                type="button"
                className={`reviews-filter-pill ${gameFilter === game ? 'active' : ''}`}
                onClick={() => {
                  setGameFilter(game);
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                {game}
              </button>
            ))}
          </div>

          <div className="reviews-select-grid">
            <select
              aria-label="Фильтр по оценке"
              className="filter-select"
              value={starFilter === 'ALL' ? 'ALL' : String(starFilter)}
              onChange={(e) => {
                setStarFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <option value="ALL">Все звёзды</option>
              <option value="5">5 ★</option>
              <option value="4">4 ★</option>
              <option value="3">3 ★</option>
              <option value="2">2 ★</option>
              <option value="1">1 ★</option>
            </select>

            <select
              aria-label="Фильтр по ответу администрации"
              className="filter-select"
              value={replyFilter}
              onChange={(e) => {
                setReplyFilter(e.target.value as AdminReplyFilter);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <option value="all">Ответы: все</option>
              <option value="with_reply">С ответом</option>
              <option value="without_reply">Без ответа</option>
            </select>

            <select
              aria-label="Сортировка отзывов"
              className="filter-select"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as ReviewSortOption);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              <option value="newest">Сначала новые</option>
              <option value="oldest">Сначала старые</option>
              <option value="highest">Высокая оценка</option>
              <option value="lowest">Низкая оценка</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button type="button" className="reset-filters-btn" onClick={resetFilters}>
              Сбросить фильтры · Найдено: {filteredReviews.length.toLocaleString('ru-RU')}
            </button>
          )}
        </div>

        {/* Clean Read-Only Reviews Feed */}
        {reviewsLoading && reviews.length === 0 ? (
          <div className="empty-state">Загрузка отзывов...</div>
        ) : filteredReviews.length === 0 ? (
          <div className="reviews-empty-card">
            <div className="reviews-empty-title">По выбранным фильтрам отзывы не найдены</div>
            <p className="reviews-empty-text">
              Попробуйте изменить параметры фильтрации или сбросить фильтры.
            </p>
          </div>
        ) : (
          <>
            <div className="reviews-list">
              {displayedReviews.map((item, idx) => (
                <article key={item.id ?? idx} className="review-card">
                  <div className="review-header">
                    <div className="review-author-info">
                      <div className="review-avatar" aria-hidden="true">
                        {(item.nickname || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="review-author-name">{item.nickname}</div>
                      </div>
                    </div>
                    {renderStarsRow(item.rating)}
                  </div>

                  <div className="review-tags">
                    <span className="review-game-tag">{item.game_name}</span>
                    <span className={`review-role-badge ${item.user_type === 'seller' ? 'seller' : 'buyer'}`}>
                      {item.user_type === 'seller' ? 'Продавец' : 'Покупатель'}
                    </span>
                    <span className="review-verified-badge">✓ Подтверждённый отзыв</span>
                    {item.amount && (
                      <span className="review-amount-tag">{formatReviewAmountDisplay(item.amount)}</span>
                    )}
                  </div>

                  <p className="review-text">{item.review_text}</p>

                  {/* Official PayRadise Admin Reply */}
                  {item.admin_reply?.text && (
                    <div className="admin-reply-card">
                      <div className="admin-reply-header">
                        <span className="admin-reply-brand">
                          <span className="admin-reply-dot" aria-hidden="true" />
                          Ответ администрации PayRadise
                        </span>
                      </div>
                      <p className="admin-reply-text">{item.admin_reply.text}</p>
                    </div>
                  )}
                </article>
              ))}
            </div>

            {/* Pagination Controls */}
            {visibleCount < filteredReviews.length ? (
              <div className="reviews-pagination-box">
                <div className="reviews-pagination-info">
                  Показано {displayedReviews.length.toLocaleString('ru-RU')} из{' '}
                  {filteredReviews.length.toLocaleString('ru-RU')} отзывов
                </div>
                <div className="reviews-pagination-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      setVisibleCount((prev) => Math.min(prev + 30, filteredReviews.length))
                    }
                  >
                    Показать ещё (+30)
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      setVisibleCount((prev) => Math.min(prev + 100, filteredReviews.length))
                    }
                  >
                    Показать ещё (+100)
                  </button>
                </div>
              </div>
            ) : (
              <div className="reviews-all-loaded-note">
                Показаны все {filteredReviews.length.toLocaleString('ru-RU')} отзывов
              </div>
            )}
          </>
        )}

        <div className="stack" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-secondary center" onClick={onBackHome}>
            НА ГЛАВНУЮ
          </button>
        </div>
      </div>
    </div>
  );
};
