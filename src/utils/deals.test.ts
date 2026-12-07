import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyDealForReview, type DealRecord } from './deals.ts';
import type { ReviewItem } from './supabase.ts';

const sampleDeals: DealRecord[] = [
  {
    deal_id: 'PR-BUY-1001',
    nickname: 'kex',
    game_name: 'BLACK RUSSIA',
    user_type: 'buyer',
    amount: '10 кк · 500 ₽',
    server_name: 'RED',
    status: 'completed',
    created_at: '2026-12-01T10:00:00Z',
    completed_at: '2026-12-01T10:05:00Z',
  },
  {
    deal_id: 'PR-SELL-2002',
    nickname: 'mr.dmitry',
    game_name: 'STANDOFF 2',
    user_type: 'seller',
    amount: '1 000 G',
    status: 'pending',
    created_at: '2026-12-02T10:00:00Z',
  },
];

test('verifyDealForReview confirms completed deal matching game and user_type', () => {
  const res = verifyDealForReview({
    dealId: 'pr-buy-1001',
    userType: 'buyer',
    gameName: 'BLACK RUSSIA',
    existingReviews: [],
    deals: sampleDeals,
  });

  assert.equal(res.valid, true);
  assert.equal(res.verified, true);
  assert.equal(res.duplicate, false);
});

test('verifyDealForReview prevents duplicate reviews for the same deal_id', () => {
  const existing: ReviewItem[] = [
    {
      id: 'r1',
      nickname: 'kex',
      rating: 5,
      game_name: 'BLACK RUSSIA',
      user_type: 'buyer',
      deal_id: 'PR-BUY-1001',
      review_text: 'Всё супер',
      verification_status: 'verified',
      moderation_status: 'approved',
    },
  ];

  const res = verifyDealForReview({
    dealId: 'PR-BUY-1001',
    userType: 'buyer',
    gameName: 'BLACK RUSSIA',
    existingReviews: existing,
    deals: sampleDeals,
  });

  assert.equal(res.valid, false);
  assert.equal(res.duplicate, true);
});

test('verifyDealForReview rejects user_type or game mismatch', () => {
  const wrongType = verifyDealForReview({
    dealId: 'PR-BUY-1001',
    userType: 'seller',
    gameName: 'BLACK RUSSIA',
    existingReviews: [],
    deals: sampleDeals,
  });
  assert.equal(wrongType.valid, false);

  const wrongGame = verifyDealForReview({
    dealId: 'PR-BUY-1001',
    userType: 'buyer',
    gameName: 'GTA 5 RP',
    existingReviews: [],
    deals: sampleDeals,
  });
  assert.equal(wrongGame.valid, false);
});

test('verifyDealForReview marks pending or unknown deals as unverified', () => {
  const pendingRes = verifyDealForReview({
    dealId: 'PR-SELL-2002',
    userType: 'seller',
    gameName: 'STANDOFF 2',
    existingReviews: [],
    deals: sampleDeals,
  });
  assert.equal(pendingRes.valid, true);
  assert.equal(pendingRes.verified, false);

  const unknownRes = verifyDealForReview({
    dealId: 'PR-EXT-9999',
    userType: 'buyer',
    gameName: 'MATRESHKA RP',
    existingReviews: [],
    deals: sampleDeals,
  });
  assert.equal(unknownRes.valid, true);
  assert.equal(unknownRes.verified, false);
});
