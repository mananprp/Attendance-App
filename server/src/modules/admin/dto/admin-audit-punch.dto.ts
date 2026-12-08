export interface AdminAuditPunchDto {
  punch_uuid: string;
  user_id: string;
  user_name: string;
  user_site_code: string | null;
  date_local: string;
  type: string;
  punch_time_utc: string;
  punch_time_local: string;
  location_type: string;
  distance_m: number | null;
  time_source: string;
  time_unverified: boolean;
  match_score: number;
  match_score_raw: number | null;
  frame_scores: string | null;
  app_version: string | null;
  ref_user_id: string | null;
  ref_photo_hash: string | null;
  ref_photo_version: number | null;
  review_flags: string[];
  site_match_threshold: number;
  margin_over_threshold: number | null;
  ref_owner_mismatch: boolean;
  ref_hash_matches_active_photo: boolean | null;
  method: string;
  marked_by_user_id: string | null;
  marked_by_name: string | null;
}

export interface AdminAuditPunchesResponseDto {
  total: number;
  items: AdminAuditPunchDto[];
}
