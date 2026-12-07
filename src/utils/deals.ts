/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ReviewCategory, ReviewItem } from './supabase.ts';

export type DealStatus = 'pending' | 'completed';

export interface DealRecord {
  deal_id: string;
  nickname: string;
  game_name: string;
  user_type: ReviewCategory;
  amount: string;
  server_name?: string;
  status: DealStatus;
  created_at: string;
  completed_at?: string;
}

const DEALS_STORAGE_KEY = 'payradise_deals_v1';

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage;
}

export function generateDealId(userType: ReviewCategory): string {
  const prefix = userType === 'seller' ? 'PR-SELL' : 'PR-BUY';
  const tsPart = Date.now().toString(36).toUpperCase().slice(-4);
  const randPart = Math.random().toString(36).toUpperCase().slice(2, 6);
  return `${prefix}-${tsPart}${randPart}`;
}

export function loadDeals(): DealRecord[] {
  if (!hasLocalStorage()) return [];
  try {
    const raw = window.localStorage.getItem(DEALS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DealRecord[]) : [];
  } catch (err) {
    console.error('Failed to read deals from localStorage', err);
    return [];
  }
}

export function saveDeals(deals: DealRecord[]): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(DEALS_STORAGE_KEY, JSON.stringify(deals));
  } catch (err) {
    console.error('Failed to save deals to localStorage', err);
  }
}

export interface CreateDealInput {
  nickname: string;
  game_name: string;
  user_type: ReviewCategory;
  amount: string;
  server_name?: string;
  status?: DealStatus;
}

export function createDeal(input: CreateDealInput): DealRecord {
  const deal: DealRecord = {
    deal_id: generateDealId(input.user_type),
    nickname: input.nickname.trim(),
    game_name: input.game_name,
    user_type: input.user_type,
    amount: input.amount,
    server_name: input.server_name,
    status: input.status ?? 'pending',
    created_at: new Date().toISOString(),
    completed_at: input.status === 'completed' ? new Date().toISOString() : undefined,
  };
  const existing = loadDeals();
  saveDeals([deal, ...existing]);
  return deal;
}

export function completeDeal(dealId: string): DealRecord[] {
  const normalized = dealId.trim().toUpperCase();
  const existing = loadDeals();
  const updated = existing.map((deal) =>
    deal.deal_id.toUpperCase() === normalized
      ? {
          ...deal,
          status: 'completed' as DealStatus,
          completed_at: deal.completed_at || new Date().toISOString(),
        }
      : deal
  );
  saveDeals(updated);
  return updated;
}

export function getDealsForUser(nickname: string | null, deals?: DealRecord[]): DealRecord[] {
  const source = deals ?? loadDeals();
  if (!nickname) return [];
  const lower = nickname.trim().toLowerCase();
  return source.filter((d) => d.nickname.trim().toLowerCase() === lower);
}

export interface DealVerificationResult {
  valid: boolean;
  verified: boolean;
  duplicate: boolean;
  deal: DealRecord | null;
  error?: string;
  notice?: string;
}

/**
 * Validates that a deal ID is not already reviewed and checks system confirmation status.
 */
export function verifyDealForReview(params: {
  dealId: string;
  userType: ReviewCategory;
  gameName: string;
  existingReviews: ReviewItem[];
  deals?: DealRecord[];
}): DealVerificationResult {
  const cleanId = (params.dealId || '').trim().toUpperCase();
  if (!cleanId) {
    return {
      valid: false,
      verified: false,
      duplicate: false,
      deal: null,
      error: 'Укажите ID завершённой сделки',
    };
  }

  if (cleanId.length < 4) {
    return {
      valid: false,
      verified: false,
      duplicate: false,
      deal: null,
      error: 'Некорректный формат ID сделки',
    };
  }

  const duplicateReview = params.existingReviews.find(
    (r) => !r.is_test && (r.deal_id || '').trim().toUpperCase() === cleanId
  );
  if (duplicateReview) {
    return {
      valid: false,
      verified: false,
      duplicate: true,
      deal: null,
      error: `Отзыв по сделке ${cleanId} уже опубликован. Повторная отправка невозможна.`,
    };
  }

  const dealsList = params.deals ?? loadDeals();
  const matchedDeal = dealsList.find((d) => d.deal_id.trim().toUpperCase() === cleanId) || null;

  if (matchedDeal) {
    if (matchedDeal.user_type !== params.userType) {
      return {
        valid: false,
        verified: false,
        duplicate: false,
        deal: matchedDeal,
        error:
          matchedDeal.user_type === 'buyer'
            ? 'Эта сделка оформлена как покупка — выберите категорию «Покупатель».'
            : 'Эта сделка оформлена как продажа — выберите категорию «Продавец».',
      };
    }

    if (matchedDeal.game_name !== params.gameName) {
      return {
        valid: false,
        verified: false,
        duplicate: false,
        deal: matchedDeal,
        error: `Сделка ${cleanId} относится к игре ${matchedDeal.game_name}. Выберите соответствующую игру.`,
      };
    }

    if (matchedDeal.status === 'completed') {
      return {
        valid: true,
        verified: true,
        duplicate: false,
        deal: matchedDeal,
      };
    }

    return {
      valid: true,
      verified: false,
      duplicate: false,
      deal: matchedDeal,
      notice:
        'Сделка ещё ожидает подтверждения администратором. Отзыв будет отправлен на модерацию без статуса подтверждённого.',
    };
  }

  return {
    valid: true,
    verified: false,
    duplicate: false,
    deal: null,
    notice:
      'ID сделки не найден среди подтверждённых в системе. Отзыв будет передан на модерацию без отметки подтверждения.',
  };
}
