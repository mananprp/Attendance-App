package com.company.attendance.core.network.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class ApiErrorDto(
    @SerialName("code") val code: String,
    @SerialName("message") val message: String,
    @SerialName("details") val details: Map<String, String>? = null
)

@Serializable
data class LoginRequestDto(
    @SerialName("user_id") val userId: String,
    @SerialName("password") val password: String
)

@Serializable
data class UserProfileDto(
    @SerialName("user_id") val userId: String,
    @SerialName("display_name") val displayName: String,
    @SerialName("role") val role: String = "EMPLOYEE",
    @SerialName("site_code") val siteCode: String = "DEFAULT_OFFICE",
    @SerialName("photo_change_used") val photoChangeUsed: Boolean,
    @SerialName("has_photo") val hasPhoto: Boolean,
    @SerialName("active_photo_version") val activePhotoVersion: Int? = null,
    @SerialName("active_photo_hash") val activePhotoHash: String? = null,
    @SerialName("permissions") val permissions: List<String> = emptyList(),
    @SerialName("evidence_capture_enabled") val evidenceCaptureEnabled: Boolean = false
)

@Serializable
data class LoginResponseDto(
    @SerialName("token") val token: String,
    @SerialName("user") val user: UserProfileDto
)

@Serializable
data class AdminSiteDto(
    @SerialName("office_id") val officeId: String,
    @SerialName("name") val name: String,
    @SerialName("latitude") val latitude: Double,
    @SerialName("longitude") val longitude: Double,
    @SerialName("radius_m") val radiusM: Int,
    @SerialName("timezone") val timezone: String,
    @SerialName("match_threshold") val matchThreshold: Float,
    @SerialName("is_active") val isActive: Boolean = true,
    @SerialName("required_manpower") val requiredManpower: Int? = null,
    @SerialName("current_manpower") val currentManpower: Int = 0
)

@Serializable
data class UserAssignedSiteDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("site_name") val siteName: String
)

@Serializable
data class AdminUserDto(
    @SerialName("user_id") val userId: String,
    @SerialName("name") val name: String,
    @SerialName("role") val role: String,
    @SerialName("site_code") val siteCode: String,
    @SerialName("site_name") val siteName: String,
    @SerialName("status") val status: String,
    @SerialName("photo_change_used") val photoChangeUsed: Boolean,
    @SerialName("assigned_sites") val assignedSites: List<UserAssignedSiteDto>? = null
)

@Serializable
data class CreateUserRequestDto(
    @SerialName("user_id") val userId: String,
    @SerialName("name") val name: String,
    @SerialName("password") val password: String,
    @SerialName("site_code") val siteCode: String = "DEFAULT_OFFICE",
    @SerialName("site_codes") val siteCodes: List<String>? = null,
    @SerialName("role") val role: String = "EMPLOYEE"
)

@Serializable
data class CreateSiteRequestDto(
    @SerialName("office_id") val officeId: String,
    @SerialName("name") val name: String,
    @SerialName("latitude") val latitude: Double,
    @SerialName("longitude") val longitude: Double,
    @SerialName("radius_m") val radiusM: Int = 100,
    @SerialName("timezone") val timezone: String = "Asia/Kolkata",
    @SerialName("match_threshold") val matchThreshold: Float = 0.46f,
    @SerialName("required_manpower") val requiredManpower: Int? = null
)

@Serializable
data class UpdateUserSiteRequestDto(
    @SerialName("site_code") val siteCode: String? = null,
    @SerialName("site_codes") val siteCodes: List<String>? = null
)

@Serializable
data class UpdateUserRoleRequestDto(
    @SerialName("role") val role: String
)

@Serializable
data class UpdateUserPasswordRequestDto(
    @SerialName("password") val password: String
)

@Serializable
data class AdminActionResponseDto(
    @SerialName("success") val success: Boolean = true,
    @SerialName("message") val message: String = ""
)

@Serializable
data class UpdateSiteRequestDto(
    @SerialName("office_id") val officeId: String? = null,
    @SerialName("name") val name: String? = null,
    @SerialName("latitude") val latitude: Double? = null,
    @SerialName("longitude") val longitude: Double? = null,
    @SerialName("radius_m") val radiusM: Int? = null,
    @SerialName("timezone") val timezone: String? = null,
    @SerialName("match_threshold") val matchThreshold: Float? = null,
    @SerialName("required_manpower") val requiredManpower: Int? = null
)

@Serializable
data class UpdateUserRequestDto(
    @SerialName("user_id") val userId: String? = null,
    @SerialName("name") val name: String? = null,
    @SerialName("role") val role: String? = null,
    @SerialName("site_code") val siteCode: String? = null,
    @SerialName("site_codes") val siteCodes: List<String>? = null
)

@Serializable
data class UserMeResponseDto(
    @SerialName("user_id") val userId: String,
    @SerialName("name") val name: String,
    @SerialName("role") val role: String,
    @SerialName("site_code") val siteCode: String,
    @SerialName("site_name") val siteName: String = "",
    @SerialName("assigned_sites") val assignedSites: List<UserAssignedSiteDto> = emptyList(),
    @SerialName("has_photo") val hasPhoto: Boolean,
    @SerialName("photo_version") val photoVersion: Int? = null,
    @SerialName("photo_hash") val photoHash: String? = null,
    @SerialName("photo_change_used") val photoChangeUsed: Boolean = false,
    @SerialName("permissions") val permissions: List<String> = emptyList(),
    @SerialName("evidence_capture_enabled") val evidenceCaptureEnabled: Boolean = false
)

@Serializable
data class AppVersionDto(
    @SerialName("latest_version_code") val latestVersionCode: Int = 0,
    @SerialName("latest_version_name") val latestVersionName: String = "",
    @SerialName("apk_download_url") val apkDownloadUrl: String? = null,
    @SerialName("release_notes") val releaseNotes: String? = null
)

@Serializable
data class OfficeSiteDto(
    @SerialName("office_id") val officeId: String,
    @SerialName("name") val name: String,
    @SerialName("latitude") val latitude: Double,
    @SerialName("longitude") val longitude: Double,
    @SerialName("radius_m") val radiusM: Int = 100
)

@Serializable
data class SiteShiftConfigDto(
    @SerialName("shift_id") val shiftId: Int,
    @SerialName("site_code") val siteCode: String,
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean = false,
    @SerialName("duty_minutes") val dutyMinutes: Int = 480,
    @SerialName("ot_enabled") val otEnabled: Boolean = true,
    @SerialName("ot_after_minutes") val otAfterMinutes: Int = 480,
    @SerialName("early_entry_minutes") val earlyEntryMinutes: Int = 60,
    @SerialName("late_entry_minutes") val lateEntryMinutes: Int = 120,
    @SerialName("checkout_grace_minutes") val checkoutGraceMinutes: Int = 360
)

@Serializable
data class AppConfigResponseDto(
    @SerialName("office_lat") val officeLat: Double,
    @SerialName("office_lng") val officeLng: Double,
    @SerialName("radius_m") val radiusM: Int,
    @SerialName("timezone") val timezone: String,
    @SerialName("sync_windows") val syncWindows: List<String>,
    @SerialName("sync_jitter_minutes") val syncJitterMinutes: Int,
    @SerialName("match_threshold") val matchThreshold: Float,
    @SerialName("assigned_sites") val assignedSites: List<OfficeSiteDto>? = null,
    @SerialName("shifts") val shifts: List<SiteShiftConfigDto>? = null,
    @SerialName("min_frames_passing") val minFramesPassing: Int? = 2,
    @SerialName("min_pairwise_consistency") val minPairwiseConsistency: Float? = 0.50f,
    @SerialName("min_frame_floor_ratio") val minFrameFloorRatio: Float? = 0.75f,
    @SerialName("proxy_evidence_required") val proxyEvidenceRequired: Boolean? = true,
    @SerialName("proxy_min_dominant_face_ratio") val proxyMinDominantFaceRatio: Float? = 2.0f,
    @SerialName("max_failed_attempts") val maxFailedAttempts: Int? = 3,
    @SerialName("cooldown_seconds") val cooldownSeconds: Int? = 60
)

@Serializable
data class PhotoUploadResponseDto(
    @SerialName("version") val version: Int = 1,
    @SerialName("photo_url") val photoUrl: String,
    @SerialName("photo_change_used") val photoChangeUsed: Boolean = false,
    @SerialName("hash") val hash: String? = null
)

@Serializable
data class PhotoDetailResponseDto(
    @SerialName("user_id") val userId: String? = null,
    @SerialName("version") val version: Int = 1,
    @SerialName("photo_url") val photoUrl: String,
    @SerialName("uploaded_at") val uploadedAt: String? = null,
    @SerialName("hash") val hash: String? = null
)

@Serializable
data class SyncPunchItemDto(
    @SerialName("punch_uuid") val punchUuid: String,
    @SerialName("user_id") val userId: String,
    @SerialName("date_local") val dateLocal: String,
    @SerialName("type") val type: String,
    @SerialName("punch_time_utc") val punchTimeUtc: String,
    @SerialName("time_source") val timeSource: String,
    @SerialName("time_unverified") val timeUnverified: Boolean,
    @SerialName("latitude") val latitude: Double,
    @SerialName("longitude") val longitude: Double,
    @SerialName("distance_m") val distanceM: Float,
    @SerialName("match_score") val matchScore: Float,
    @SerialName("image_file_name") val imageFileName: String? = null,
    @SerialName("location_type") val locationType: String = "OFFICE",
    @SerialName("shift_type") val shiftType: String = "GENERAL",
    @SerialName("ref_user_id") val refUserId: String? = null,
    @SerialName("ref_photo_hash") val refPhotoHash: String? = null,
    @SerialName("ref_photo_version") val refPhotoVersion: Int? = null,
    @SerialName("frame_scores") val frameScores: String? = null,
    @SerialName("app_version") val appVersion: String? = null,
    @SerialName("match_score_raw") val matchScoreRaw: Float? = null,
    @SerialName("shift_id") val shiftId: Int? = null,
    @SerialName("site_code") val siteCode: String? = null
)

@Serializable
data class PunchSyncResultDto(
    @SerialName("punch_uuid") val punchUuid: String,
    @SerialName("status") val status: String, // ACCEPTED, DUPLICATE, REJECTED
    @SerialName("reason") val reason: String? = null,
    @SerialName("code") val code: String? = null,
    @SerialName("shift_id") val shiftId: Int? = null,
    @SerialName("shift_name") val shiftName: String? = null,
    @SerialName("shift_date") val shiftDate: String? = null
)

@Serializable
data class TodayShiftStatusDto(
    @SerialName("shift_id") val shiftId: Int,
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean = false,
    @SerialName("duty_minutes") val dutyMinutes: Int = 480,
    @SerialName("ot_enabled") val otEnabled: Boolean = true,
    @SerialName("ot_after_minutes") val otAfterMinutes: Int = 480,
    @SerialName("early_entry_minutes") val earlyEntryMinutes: Int = 60,
    @SerialName("late_entry_minutes") val lateEntryMinutes: Int = 120,
    @SerialName("checkout_grace_minutes") val checkoutGraceMinutes: Int = 360,
    @SerialName("required") val required: Int? = null,
    @SerialName("filled") val filled: Int = 0,
    @SerialName("remaining") val remaining: Int? = null
)

@Serializable
data class TodaySiteShiftsResponseDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("date") val date: String,
    @SerialName("shifts") val shifts: List<TodayShiftStatusDto> = emptyList()
)

@Serializable
data class DeletePunchRequestDto(
    @SerialName("reason") val reason: String
)

@Serializable
data class DeletePunchResponseDto(
    @SerialName("success") val success: Boolean = true,
    @SerialName("deleted_count") val deletedCount: Int = 0,
    @SerialName("shift_date") val shiftDate: String = "",
    @SerialName("user_id") val userId: String = ""
)

@Serializable
data class TodayByShiftRecordDto(
    @SerialName("user_id") val userId: String,
    @SerialName("user_name") val userName: String,
    @SerialName("role") val role: String = "EMPLOYEE",
    @SerialName("in_punch_uuid") val inPunchUuid: String? = null,
    @SerialName("in_time_utc") val inTimeUtc: String? = null,
    @SerialName("out_time_utc") val outTimeUtc: String? = null,
    @SerialName("location_type") val locationType: String = "OFFICE",
    @SerialName("method") val method: String = "SELF",
    @SerialName("ot_minutes") val otMinutes: Int = 0,
    @SerialName("status") val status: String = "IN_PROGRESS"
)

@Serializable
data class TodayByShiftGroupDto(
    @SerialName("shift_id") val shiftId: Int? = null,
    @SerialName("shift_name") val shiftName: String,
    @SerialName("start_time") val startTime: String? = null,
    @SerialName("end_time") val endTime: String? = null,
    @SerialName("ot_enabled") val otEnabled: Boolean = false,
    @SerialName("records") val records: List<TodayByShiftRecordDto> = emptyList()
)

@Serializable
data class TodayRejectedPunchDto(
    @SerialName("id") val id: Int = 0,
    @SerialName("punch_uuid") val punchUuid: String,
    @SerialName("user_id") val userId: String,
    @SerialName("user_name") val userName: String,
    @SerialName("shift_id") val shiftId: Int? = null,
    @SerialName("shift_name") val shiftName: String? = null,
    @SerialName("type") val type: String,
    @SerialName("method") val method: String = "SELF",
    @SerialName("rejection_code") val rejectionCode: String,
    @SerialName("rejection_reason") val rejectionReason: String,
    @SerialName("punch_time_utc") val punchTimeUtc: String
)

@Serializable
data class TodayByShiftSiteDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("site_name") val siteName: String,
    @SerialName("shifts") val shifts: List<TodayByShiftGroupDto> = emptyList(),
    @SerialName("rejected_punches") val rejectedPunches: List<TodayRejectedPunchDto> = emptyList()
)

@Serializable
data class TodayByShiftResponseDto(
    @SerialName("date") val date: String,
    @SerialName("sites") val sites: List<TodayByShiftSiteDto> = emptyList()
)

@Serializable
data class AdminSiteShiftDto(
    @SerialName("id") val id: Int,
    @SerialName("site_code") val siteCode: String,
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean = false,
    @SerialName("duty_minutes") val dutyMinutes: Int = 480,
    @SerialName("ot_enabled") val otEnabled: Boolean = true,
    @SerialName("ot_after_minutes") val otAfterMinutes: Int = 480,
    @SerialName("early_entry_minutes") val earlyEntryMinutes: Int = 60,
    @SerialName("late_entry_minutes") val lateEntryMinutes: Int = 120,
    @SerialName("checkout_grace_minutes") val checkoutGraceMinutes: Int = 360,
    @SerialName("is_active") val isActive: Boolean = true
)

@Serializable
data class CreateShiftRequestDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean,
    @SerialName("duty_minutes") val dutyMinutes: Int,
    @SerialName("ot_enabled") val otEnabled: Boolean,
    @SerialName("ot_after_minutes") val otAfterMinutes: Int,
    @SerialName("early_entry_minutes") val earlyEntryMinutes: Int = 60,
    @SerialName("late_entry_minutes") val lateEntryMinutes: Int = 120,
    @SerialName("checkout_grace_minutes") val checkoutGraceMinutes: Int = 360
)

@Serializable
data class UpdateShiftRequestDto(
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean,
    @SerialName("duty_minutes") val dutyMinutes: Int,
    @SerialName("ot_enabled") val otEnabled: Boolean,
    @SerialName("ot_after_minutes") val otAfterMinutes: Int,
    @SerialName("early_entry_minutes") val earlyEntryMinutes: Int = 60,
    @SerialName("late_entry_minutes") val lateEntryMinutes: Int = 120,
    @SerialName("checkout_grace_minutes") val checkoutGraceMinutes: Int = 360
)

@Serializable
data class ManpowerSiteDto(
    @SerialName("office_id") val officeId: String,
    @SerialName("name") val name: String
)

@Serializable
data class ManpowerShiftRowDto(
    @SerialName("shift_id") val shiftId: Int,
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean = false,
    @SerialName("duty_minutes") val dutyMinutes: Int = 480,
    @SerialName("ot_enabled") val otEnabled: Boolean = true,
    @SerialName("required_count") val requiredCount: Int? = null,
    @SerialName("effective_from") val effectiveFrom: String? = null
)

@Serializable
data class ShiftPresetOptionDto(
    @SerialName("name") val name: String,
    @SerialName("start_time") val startTime: String,
    @SerialName("end_time") val endTime: String,
    @SerialName("crosses_midnight") val crossesMidnight: Boolean = false,
    @SerialName("ot_enabled") val otEnabled: Boolean = true,
    @SerialName("configured") val configured: Boolean = false
)

@Serializable
data class ManpowerPageResponseDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("site_name") val siteName: String,
    @SerialName("date") val date: String,
    @SerialName("today") val today: String,
    @SerialName("is_past_date") val isPastDate: Boolean = false,
    @SerialName("available_presets") val availablePresets: List<ShiftPresetOptionDto> = emptyList(),
    @SerialName("shifts") val shifts: List<ManpowerShiftRowDto> = emptyList()
)

@Serializable
data class ManpowerEntryDto(
    @SerialName("shift_id") val shiftId: Int? = null,
    @SerialName("shift_name") val shiftName: String? = null,
    @SerialName("required_count") val requiredCount: Int
)

@Serializable
data class UpsertManpowerRequestDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("effective_from") val effectiveFrom: String,
    @SerialName("entries") val entries: List<ManpowerEntryDto>
)

@Serializable
data class SyncBatchResponseDto(
    @SerialName("batch_id") val batchId: String,
    @SerialName("processed_count") val processedCount: Int,
    @SerialName("results") val results: List<PunchSyncResultDto>
)

@Serializable
data class DaySummaryDto(
    @SerialName("date_local") val dateLocal: String,
    @SerialName("in_time") val inTime: String? = null,
    @SerialName("out_time") val outTime: String? = null,
    @SerialName("status") val status: String, // COMPLETE, MISSED_PUNCH, NO_RECORD
    @SerialName("time_unverified") val timeUnverified: Boolean = false,
    @SerialName("shift_type") val shiftType: String = "GENERAL"
)

@Serializable
data class MonthlyAttendanceResponseDto(
    @SerialName("month") val month: String,
    @SerialName("days") val days: List<DaySummaryDto>,
    @SerialName("punches") val punches: List<SyncPunchItemDto>
)

@Serializable
data class ModelManifestItemDto(
    @SerialName("name") val name: String,
    @SerialName("file_name") val fileName: String,
    @SerialName("size_bytes") val sizeBytes: Long,
    @SerialName("sha256") val sha256: String,
    @SerialName("download_url") val downloadUrl: String
)

@Serializable
data class ModelManifestResponseDto(
    @SerialName("models") val models: List<ModelManifestItemDto>,
    @SerialName("total_size_bytes") val totalSizeBytes: Long
)

@Serializable
data class EvidenceUploadFrameRequestDto(
    @SerialName("frame_index") val frameIndex: Int,
    @SerialName("size_bytes") val sizeBytes: Long,
    @SerialName("content_type") val contentType: String = "image/jpeg"
)

@Serializable
data class RequestPunchEvidenceUrlsDto(
    @SerialName("frames") val frames: List<EvidenceUploadFrameRequestDto>
)

@Serializable
data class EvidenceUploadUrlItemDto(
    @SerialName("frame_index") val frameIndex: Int,
    @SerialName("key") val key: String,
    @SerialName("upload_url") val uploadUrl: String,
    @SerialName("expires_in_seconds") val expiresInSeconds: Int = 600
)

@Serializable
data class RequestPunchEvidenceUrlsResponseDto(
    @SerialName("punch_id") val punchId: String,
    @SerialName("items") val items: List<EvidenceUploadUrlItemDto>
)

@Serializable
data class ConfirmEvidenceFrameDto(
    @SerialName("frame_index") val frameIndex: Int,
    @SerialName("key") val key: String,
    @SerialName("frame_score") val frameScore: Float? = null
)

@Serializable
data class ConfirmPunchEvidenceDto(
    @SerialName("frames") val frames: List<ConfirmEvidenceFrameDto>
)

@Serializable
data class ConfirmPunchEvidenceResponseDto(
    @SerialName("punch_id") val punchId: String,
    @SerialName("saved_count") val savedCount: Int
)

@Serializable
data class RequestStopPhotoUrlDto(
    @SerialName("size_bytes") val sizeBytes: Long,
    @SerialName("content_type") val contentType: String = "image/jpeg"
)

@Serializable
data class RequestStopPhotoUrlResponseDto(
    @SerialName("stop_id") val stopId: String,
    @SerialName("key") val key: String,
    @SerialName("upload_url") val uploadUrl: String,
    @SerialName("expires_in_seconds") val expiresInSeconds: Int = 600
)

@Serializable
data class ConfirmStopPhotoDto(
    @SerialName("key") val key: String
)

@Serializable
data class ConfirmStopPhotoResponseDto(
    @SerialName("stop_id") val stopId: String,
    @SerialName("photo_size") val photoSize: Int,
    @SerialName("photo_uploaded_at") val photoUploadedAt: String
)

@Serializable
data class ProxyRosterEmployeeDto(
    @SerialName("user_id") val userId: String,
    @SerialName("display_name") val displayName: String,
    @SerialName("has_photo") val hasPhoto: Boolean,
    @SerialName("photo_hash") val photoHash: String? = null,
    @SerialName("photo_version") val photoVersion: Int? = null,
    @SerialName("in_time") val inTime: String? = null,
    @SerialName("out_time") val outTime: String? = null,
    @SerialName("in_punch_uuid") val inPunchUuid: String? = null
)

@Serializable
data class ProxyRosterResponseDto(
    @SerialName("site_code") val siteCode: String,
    @SerialName("date_local") val dateLocal: String,
    @SerialName("employees") val employees: List<ProxyRosterEmployeeDto>
)

@Serializable
data class ProxySyncPunchItemDto(
    @SerialName("punch_uuid") val punchUuid: String,
    @SerialName("user_id") val userId: String,
    @SerialName("target_user_id") val targetUserId: String,
    @SerialName("site_code") val siteCode: String,
    @SerialName("date_local") val dateLocal: String,
    @SerialName("type") val type: String,
    @SerialName("punch_time_utc") val punchTimeUtc: String,
    @SerialName("time_source") val timeSource: String,
    @SerialName("time_unverified") val timeUnverified: Boolean,
    @SerialName("latitude") val latitude: Double,
    @SerialName("longitude") val longitude: Double,
    @SerialName("distance_m") val distanceM: Float,
    @SerialName("match_score") val matchScore: Float,
    @SerialName("location_type") val locationType: String = "OFFICE",
    @SerialName("shift_type") val shiftType: String = "GENERAL",
    @SerialName("ref_user_id") val refUserId: String? = null,
    @SerialName("ref_photo_hash") val refPhotoHash: String? = null,
    @SerialName("ref_photo_version") val refPhotoVersion: Int? = null,
    @SerialName("frame_scores") val frameScores: String? = null,
    @SerialName("app_version") val appVersion: String? = null,
    @SerialName("match_score_raw") val matchScoreRaw: Float? = null,
    @SerialName("marker_latitude") val markerLatitude: Double,
    @SerialName("marker_longitude") val markerLongitude: Double,
    @SerialName("marker_distance_m") val markerDistanceM: Float? = null
)

@Serializable
data class ProxySyncBatchRequestDto(
    @SerialName("items") val items: List<ProxySyncPunchItemDto>
)
