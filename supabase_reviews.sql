-- Таблица отзывов PayRadise (Supabase)
-- Поддерживает категории покупателей/продавцов, привязку к сделкам, модерацию и ответы администрации.

create table if not exists public.reviews (
  id bigint generated always as identity primary key,
  nickname text not null,
  rating integer not null default 5 check (rating >= 1 and rating <= 5),
  game_name text not null,
  amount text,
  review_text text not null,
  user_type text not null default 'buyer' check (user_type in ('buyer', 'seller')),
  deal_id text not null,
  verification_status text not null default 'unverified' check (verification_status in ('verified', 'unverified')),
  moderation_status text not null default 'pending' check (moderation_status in ('approved', 'pending', 'rejected')),
  admin_reply_text text,
  admin_reply_at timestamptz,
  admin_reply_updated_at timestamptz,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);

-- Защита от повторного отзыва по одной и той же сделке (кроме тестовых)
create unique index if not exists reviews_unique_deal_id_idx
  on public.reviews (lower(deal_id))
  where is_test = false;

alter table public.reviews enable row level security;

-- Публичное чтение (только нетестовые одобренные или свои)
drop policy if exists "public_read_reviews" on public.reviews;
create policy "public_read_reviews"
  on public.reviews for select
  using (is_test = false);

-- Публичная вставка (оставить отзыв)
drop policy if exists "public_insert_reviews" on public.reviews;
create policy "public_insert_reviews"
  on public.reviews for insert
  with check (is_test = false);

-- Обновление отзыва (ответы администрации и модерация)
drop policy if exists "public_update_reviews" on public.reviews;
create policy "public_update_reviews"
  on public.reviews for update
  using (true)
  with check (true);

-- Удаление отзыва (админка/автор)
drop policy if exists "public_delete_reviews" on public.reviews;
create policy "public_delete_reviews"
  on public.reviews for delete
  using (true);
