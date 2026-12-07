/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://kbjfzrgbyuomwrfvmlok.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_S9sR_KMoOFqqyDdYNsgYHQ_6f9Ip2Ym';

declare global {
  interface Window {
    supabase?: {
      createClient: (url: string, key: string) => any;
    };
  }
}

export const db = (typeof window !== 'undefined' && window.supabase?.createClient)
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export type ReviewCategory = 'buyer' | 'seller';
export type VerificationStatus = 'verified' | 'unverified';
export type ModerationStatus = 'approved' | 'pending' | 'rejected';

export interface AdminReply {
  text: string;
  replied_at: string;
  updated_at?: string;
  author?: string;
}

export interface ReviewItem {
  id?: string | number;
  nickname: string;
  rating: number;
  game_name: string;
  amount?: number | string;
  review_text: string;
  created_at?: string;
  user_type?: ReviewCategory;
  deal_id?: string;
  verification_status?: VerificationStatus;
  moderation_status?: ModerationStatus;
  admin_reply?: AdminReply | null;
  // Flat DB columns support when mapped from Supabase
  admin_reply_text?: string | null;
  admin_reply_at?: string | null;
  admin_reply_updated_at?: string | null;
  is_test?: boolean;
}
