import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_REVIEW_GAMES,
  TARGET_BUYER_REVIEWS,
  TARGET_SELLER_REVIEWS,
  TARGET_TOTAL_REVIEWS,
  computeCategoryStats,
  computeStoreStats,
  filterAndSortReviews,
  generateStoreReviews,
  mergeReviews,
  sortReviews,
  suggestAdminReply,
  formatReviewAmountDisplay,
} from './reviews.ts';
import type { ReviewItem } from './supabase.ts';

test('sortReviews orders items newest first', () => {
  const reviews: ReviewItem[] = [
    { id: '1', nickname: 'kex', rating: 5, game_name: 'BLACK RUSSIA', amount: 10, review_text: 'Good', created_at: '2026-01-01T10:00:00Z' },
    { id: '2', nickname: 'mr.dmitry', rating: 4, game_name: 'STANDOFF 2', amount: 20, review_text: 'Nice', created_at: '2026-01-02T10:00:00Z' },
  ];
  const sorted = sortReviews(reviews);
  assert.equal(sorted[0].id, '2');
  assert.equal(sorted[1].id, '1');
});

test('mergeReviews removes duplicates by id and deal_id and excludes test items', () => {
  const local: ReviewItem[] = [
    { id: 'common', nickname: 'Local', rating: 3, game_name: 'BLACK RUSSIA', deal_id: 'D1', amount: 5, review_text: 'Local', created_at: '2026-01-01T12:00:00Z' },
    { id: 'only_local', nickname: 'L2', rating: 5, game_name: 'GTA 5 RP', deal_id: 'D2', amount: 10, review_text: 'L2', created_at: '2026-01-01T13:00:00Z' },
    { id: 'leaked_test', nickname: 'Tester', rating: 5, game_name: 'GTA 5 RP', deal_id: 'D9', is_test: true, review_text: 'Test', created_at: '2026-01-01T15:00:00Z' },
  ];
  const remote: ReviewItem[] = [
    { id: 'common', nickname: 'Remote', rating: 5, game_name: 'BLACK RUSSIA', deal_id: 'D1', amount: 5, review_text: 'Remote updated', created_at: '2026-01-01T12:00:00Z' },
    { id: 'only_remote', nickname: 'R2', rating: 4, game_name: 'STANDOFF 2', deal_id: 'D3', amount: 50, review_text: 'R2', created_at: '2026-01-01T14:00:00Z' },
  ];
  const merged = mergeReviews(local, remote);
  assert.equal(merged.length, 3);
  assert.equal(merged.find(r => r.id === 'leaked_test'), undefined);
  assert.equal(merged.find(r => r.id === 'common')?.nickname, 'Remote');
});

test('computeStoreStats calculates exact arithmetic average, rounds to 1 decimal, and ignores unverified/test reviews', () => {
  const mixed: ReviewItem[] = [
    ...Array.from({ length: 80 }, (_, i) => ({
      id: `b5_${i}`,
      nickname: `buyer5_${i}`,
      rating: 5,
      game_name: 'BLACK RUSSIA',
      user_type: 'buyer' as const,
      deal_id: `PB5-${i}`,
      verification_status: 'verified' as const,
      moderation_status: 'approved' as const,
      review_text: 'Отлично',
      created_at: '2026-12-01T10:00:00Z',
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `b4_${i}`,
      nickname: `buyer4_${i}`,
      rating: 4,
      game_name: 'GTA 5 RP',
      user_type: 'buyer' as const,
      deal_id: `PB4-${i}`,
      verification_status: 'verified' as const,
      moderation_status: 'approved' as const,
      review_text: 'Хорошо',
      created_at: '2026-12-01T10:00:00Z',
    })),
    {
      id: 's3',
      nickname: 'seller_a',
      rating: 3,
      game_name: 'STANDOFF 2',
      user_type: 'seller',
      deal_id: 'PS-1',
      verification_status: 'verified',
      moderation_status: 'approved',
      review_text: 'Долго',
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 's5',
      nickname: 'seller_b',
      rating: 5,
      game_name: 'MATRESHKA RP',
      user_type: 'seller',
      deal_id: 'PS-2',
      verification_status: 'verified',
      moderation_status: 'approved',
      review_text: 'Супер',
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'unv',
      nickname: 'unverified_u',
      rating: 1,
      game_name: 'BLACK RUSSIA',
      user_type: 'buyer',
      deal_id: 'UNV-1',
      verification_status: 'unverified',
      moderation_status: 'pending',
      review_text: 'Не проверено',
    },
    {
      id: 'tst',
      nickname: 'test_u',
      rating: 1,
      game_name: 'BLACK RUSSIA',
      user_type: 'buyer',
      deal_id: 'TST-1',
      verification_status: 'verified',
      moderation_status: 'approved',
      review_text: 'Тест',
      is_test: true,
    },
  ];

  const stats = computeStoreStats(mixed, true);
  assert.equal(stats.buyer.verifiedCount, 100);
  assert.equal(stats.buyer.ratingSum, 480);
  assert.equal(stats.buyer.averageRounded, 4.8);
  assert.equal(stats.buyer.formattedRating, '4,8');

  assert.equal(stats.seller.verifiedCount, 2);
  assert.equal(stats.seller.averageRounded, 4.0);
  assert.equal(stats.seller.formattedRating, '4,0');

  assert.equal(stats.overall.verifiedCount, 102);
  assert.equal(stats.overall.averageRounded, 4.8);
});

test('filterAndSortReviews applies combined category, game, star, date, admin reply and sort filters', () => {
  const now = new Date('2026-12-07T12:00:00Z').getTime();
  const sample: ReviewItem[] = [
    {
      id: '1',
      nickname: 'kex',
      rating: 4,
      game_name: 'BLACK RUSSIA',
      user_type: 'buyer',
      deal_id: 'D1',
      verification_status: 'verified',
      moderation_status: 'approved',
      review_text: 'Задержка',
      created_at: '2026-12-07T10:00:00Z',
      admin_reply: { text: 'Ответ', replied_at: '2026-12-07T10:30:00Z' },
    },
    {
      id: '2',
      nickname: 'nyx',
      rating: 5,
      game_name: 'BLACK RUSSIA',
      user_type: 'buyer',
      deal_id: 'D2',
      verification_status: 'verified',
      moderation_status: 'approved',
      review_text: 'Топ',
      created_at: '2026-11-01T10:00:00Z',
      admin_reply: null,
    },
    {
      id: '3',
      nickname: 'mr.dmitry',
      rating: 4,
      game_name: 'BLACK RUSSIA',
      user_type: 'seller',
      deal_id: 'D3',
      verification_status: 'verified',
      moderation_status: 'approved',
      review_text: 'Продал',
      created_at: '2026-12-07T09:00:00Z',
      admin_reply: { text: 'Ответ продавцу', replied_at: '2026-12-07T09:30:00Z' },
    },
  ];

  const res = filterAndSortReviews(sample, {
    userType: 'buyer',
    game: 'BLACK RUSSIA',
    starRating: 4,
    dateRange: 'today',
    adminReply: 'with_reply',
    sortBy: 'newest',
    referenceNowMs: now,
  });

  assert.equal(res.length, 1);
  assert.equal(res[0].id, '1');
});

test('generateStoreReviews produces 1793 buyers + 1254 sellers = 3047 unique, verified reviews with unique texts & nicknames', () => {
  const reviews = generateStoreReviews();
  assert.equal(reviews.length, TARGET_TOTAL_REVIEWS);

  const buyers = reviews.filter((r) => r.user_type === 'buyer');
  const sellers = reviews.filter((r) => r.user_type === 'seller');
  assert.equal(buyers.length, TARGET_BUYER_REVIEWS);
  assert.equal(sellers.length, TARGET_SELLER_REVIEWS);

  // Every review is confirmed and public (no test flags)
  assert.ok(
    reviews.every(
      (r) =>
        r.is_test === false &&
        r.verification_status === 'verified' &&
        r.moderation_status === 'approved'
    )
  );

  // Strict uniqueness for all 3,047 nicknames and all 3,047 review texts
  const uniqueNicks = new Set(reviews.map((r) => r.nickname.toLowerCase()));
  assert.equal(uniqueNicks.size, TARGET_TOTAL_REVIEWS);

  const uniqueTexts = new Set(reviews.map((r) => r.review_text.toLowerCase()));
  assert.equal(uniqueTexts.size, TARGET_TOTAL_REVIEWS);

  // Every 4-star and 3-star review is unique too, with strong opening diversity
  const fourStars = reviews.filter((r) => r.rating === 4);
  const threeStars = reviews.filter((r) => r.rating === 3);
  assert.equal(new Set(fourStars.map((r) => r.review_text.toLowerCase())).size, fourStars.length);
  assert.equal(new Set(threeStars.map((r) => r.review_text.toLowerCase())).size, threeStars.length);
  const uniquePrefixes = new Set(reviews.map((r) => r.review_text.toLowerCase().slice(0, 30)));
  assert.ok(uniquePrefixes.size > 1800, `Expected high opening prefix diversity, got ${uniquePrefixes.size}`);

  // Strict cross-game isolation: zero Standoff mechanics in RP games and zero RP mechanics in Standoff 2
  const rpGames = reviews.filter((r) => r.game_name !== 'STANDOFF 2');
  const so2Games = reviews.filter((r) => r.game_name === 'STANDOFF 2');
  assert.equal(
    rpGames.filter((r) => /скин|(?<![а-яё])(голда|голду|голды|голде|голдой|рынок|рынка|рынке|выкуп|выкупили|выкупали|наклейк|аркан|ножик|керамбит|перчи)(?![а-яё])/i.test(r.review_text)).length,
    0,
    'RP reviews must never reference Standoff skins, gold, or market buyouts'
  );
  assert.equal(
    so2Games.filter((r) => /(?<![а-яё])(вирт|вирты|виртов|виртам|виртами|кк|сервер|сервак|сервера|сервере|банкомат|автосалон|дальнобое|арзамас|вайнвуд)(?![а-яё])/i.test(r.review_text)).length,
    0,
    'Standoff 2 reviews must never reference RP virtual currency, servers, or banks'
  );

  // Contains realistic informal/lowercase/slang/typo reviews alongside formal ones
  assert.ok(reviews.some((r) => /^[а-яёa-z0-9]/.test(r.review_text) && r.review_text.charAt(0) === r.review_text.charAt(0).toLowerCase()));
  assert.ok(reviews.some((r) => /(спс|норм|пасиб|быстра|вабще|чотко)/.test(r.review_text)));

  for (const game of ALLOWED_REVIEW_GAMES) {
    assert.ok(buyers.some((r) => r.game_name === game));
    assert.ok(sellers.some((r) => r.game_name === game));
  }

  // Every 3-star and 4-star review has an official PayRadise admin reply
  assert.ok(reviews.filter((r) => r.rating <= 4).every((r) => Boolean(r.admin_reply?.text)));

  const stats = computeCategoryStats(reviews);
  assert.equal(stats.verifiedCount, TARGET_TOTAL_REVIEWS);
  assert.equal(stats.averageRounded, 4.8);
});

test('suggestAdminReply tailors reply to review rating and topic', () => {
  const payout = suggestAdminReply({ rating: 4, user_type: 'seller', review_text: 'Задержка выплаты на карту' });
  assert.match(payout, /задержку выплаты/);

  const support = suggestAdminReply({ rating: 4, user_type: 'buyer', review_text: 'Долго отвечала поддержка' });
  assert.match(support, /службы поддержки/);

  const three = suggestAdminReply({ rating: 3, user_type: 'buyer', review_text: 'Долгое ожидание' });
  assert.match(three, /искренние извинения/);
});

test('formatReviewAmountDisplay formats numbers and passes through combined strings', () => {
  assert.equal(formatReviewAmountDisplay('5 кк · 300 ₽'), '5 кк · 300 ₽');
  assert.equal(formatReviewAmountDisplay('500 G · 275 ₽'), '500 G · 275 ₽');
  assert.ok(formatReviewAmountDisplay('1500').includes('500') && formatReviewAmountDisplay('1500').includes('₽'));
});

test('generateStoreReviews adheres strictly to exact buyer/seller rates per game', () => {
  const reviews = generateStoreReviews();
  const gtaAllowed = new Set(['1 кк · 1 000 ₽', '2 кк · 2 000 ₽', '3 кк · 3 000 ₽', '5 кк · 4 750 ₽', '8 кк · 7 600 ₽', '10 кк · 9 000 ₽', '15 кк · 13 500 ₽']);

  for (const rev of reviews) {
    const amountStr = String(rev.amount);
    if (rev.game_name === 'GTA 5 RP') {
      assert.ok(gtaAllowed.has(amountStr), `Unexpected GTA 5 RP amount label: ${amountStr}`);
      continue;
    }

    const parts = amountStr.split('·').map((p) => p.trim());
    assert.equal(parts.length, 2, `Expected unit · price format, got: ${amountStr}`);
    const qty = Number(parts[0].replace(/[^\d]/g, ''));
    const rub = Number(parts[1].replace(/[^\d]/g, ''));

    if (rev.game_name === 'BLACK RUSSIA') {
      const expectedRate = rev.user_type === 'buyer' ? 50 : 35;
      assert.equal(rub, qty * expectedRate, `BLACK RUSSIA ${rev.user_type}: ${amountStr}`);
    } else if (rev.game_name === 'MATRESHKA RP') {
      const expectedRate = rev.user_type === 'buyer' ? 80 : 65;
      assert.equal(rub, qty * expectedRate, `MATRESHKA RP ${rev.user_type}: ${amountStr}`);
    } else if (rev.game_name === 'STANDOFF 2') {
      const expectedPer100 = rev.user_type === 'buyer' ? 75 : 60;
      assert.equal(rub, (qty / 100) * expectedPer100, `STANDOFF 2 ${rev.user_type}: ${amountStr}`);
    }

    const textPriceMatch = rev.review_text.match(/(\d[\d\s]*)\s*₽/);
    if (textPriceMatch) {
      const textRub = Number(textPriceMatch[1].replace(/\s+/g, ''));
      assert.equal(textRub, rub, `Review text price mismatch: ${rev.review_text} vs ${amountStr}`);
    }
  }
});

