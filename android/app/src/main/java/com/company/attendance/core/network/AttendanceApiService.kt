package com.company.attendance.core.network

import com.company.attendance.core.network.model.AppConfigResponseDto
import com.company.attendance.core.network.model.LoginRequestDto
import com.company.attendance.core.network.model.LoginResponseDto
import com.company.attendance.core.network.model.ModelManifestResponseDto
import com.company.attendance.core.network.model.MonthlyAttendanceResponseDto
import com.company.attendance.core.network.model.PhotoDetailResponseDto
import com.company.attendance.core.network.model.PhotoUploadResponseDto
import com.company.attendance.core.network.model.SyncBatchResponseDto
import com.company.attendance.core.network.model.AdminSiteDto
import com.company.attendance.core.network.model.AdminUserDto
import com.company.attendance.core.network.model.CreateUserRequestDto
import com.company.attendance.core.network.model.CreateSiteRequestDto
import com.company.attendance.core.network.model.UpdateUserSiteRequestDto
import com.company.attendance.core.network.model.UpdateUserRoleRequestDto
import com.company.attendance.core.network.model.UpdateUserPasswordRequestDto
import com.company.attendance.core.network.model.UpdateUserRequestDto
import com.company.attendance.core.network.model.UpdateSiteRequestDto
import com.company.attendance.core.network.model.UserMeResponseDto
import com.company.attendance.core.network.model.AdminActionResponseDto
import com.company.attendance.core.network.model.AdminSiteShiftDto
import com.company.attendance.core.network.model.CreateShiftRequestDto
import com.company.attendance.core.network.model.DeletePunchRequestDto
import com.company.attendance.core.network.model.DeletePunchResponseDto
import com.company.attendance.core.network.model.ManpowerPageResponseDto
import com.company.attendance.core.network.model.ManpowerSiteDto
import com.company.attendance.core.network.model.TodayByShiftResponseDto
import com.company.attendance.core.network.model.TodaySiteShiftsResponseDto
import com.company.attendance.core.network.model.UpdateShiftRequestDto
import com.company.attendance.core.network.model.UpsertManpowerRequestDto
import okhttp3.MultipartBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.HTTP
import retrofit2.http.Header
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.Path
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Query

interface AttendanceApiService {

    @POST("auth/login")
    suspend fun login(
        @Body request: LoginRequestDto
    ): Response<LoginResponseDto>

    @GET("config")
    suspend fun getConfig(): Response<AppConfigResponseDto>

    @GET("users/me")
    suspend fun getCurrentUserProfile(): Response<UserMeResponseDto>

    @Multipart
    @POST("users/me/photo")
    suspend fun uploadPhotoV1(
        @Part photo: MultipartBody.Part
    ): Response<PhotoUploadResponseDto>

    @Multipart
    @PUT("users/me/photo")
    suspend fun replacePhotoV2(
        @Part photo: MultipartBody.Part
    ): Response<PhotoUploadResponseDto>

    @GET("users/me/photo")
    suspend fun getActivePhoto(): Response<PhotoDetailResponseDto>

    @GET("users/me/photo")
    suspend fun getActivePhotoWithToken(
        @Header("Authorization") auth: String
    ): Response<PhotoDetailResponseDto>

    @Multipart
    @POST("attendance/sync")
    suspend fun syncPunches(
        @Part batchJson: MultipartBody.Part,
        @Part images: List<MultipartBody.Part> = emptyList()
    ): Response<SyncBatchResponseDto>

    @GET("attendance")
    suspend fun getMonthlyAttendance(
        @Query("month") month: String
    ): Response<MonthlyAttendanceResponseDto>

    @GET("attendance/shifts/today")
    suspend fun getTodaySiteShifts(
        @Query("site_code") siteCode: String
    ): Response<TodaySiteShiftsResponseDto>

    @HTTP(method = "DELETE", path = "admin/punches/{punchUuid}", hasBody = true)
    suspend fun deletePunch(
        @Path("punchUuid") punchUuid: String,
        @Body request: DeletePunchRequestDto
    ): Response<DeletePunchResponseDto>

    @GET("admin/reports/manpower/today-by-shift")
    suspend fun getTodayByShift(
        @Query("site_codes") siteCodes: String? = null
    ): Response<TodayByShiftResponseDto>

    @GET("admin/shifts")
    suspend fun getShifts(
        @Query("site_code") siteCode: String? = null,
        @Query("include_inactive") includeInactive: Boolean = true
    ): Response<List<AdminSiteShiftDto>>

    @POST("admin/shifts")
    suspend fun createShift(
        @Body request: CreateShiftRequestDto
    ): Response<AdminSiteShiftDto>

    @PATCH("admin/shifts/{id}")
    suspend fun updateShift(
        @Path("id") id: Int,
        @Body request: UpdateShiftRequestDto
    ): Response<AdminSiteShiftDto>

    @PATCH("admin/shifts/{id}/deactivate")
    suspend fun deactivateShift(
        @Path("id") id: Int
    ): Response<AdminSiteShiftDto>

    @PATCH("admin/shifts/{id}/activate")
    suspend fun activateShift(
        @Path("id") id: Int
    ): Response<AdminSiteShiftDto>

    @GET("admin/manpower/sites")
    suspend fun getManpowerSites(): Response<List<ManpowerSiteDto>>

    @GET("admin/manpower")
    suspend fun getManpower(
        @Query("site_code") siteCode: String,
        @Query("date") date: String? = null
    ): Response<ManpowerPageResponseDto>

    @PUT("admin/manpower")
    suspend fun saveManpower(
        @Body request: UpsertManpowerRequestDto
    ): Response<ManpowerPageResponseDto>

    @GET("models/manifest")
    suspend fun getModelManifest(): Response<ModelManifestResponseDto>

    // Admin endpoints
    @GET("admin/sites")
    suspend fun getAdminSites(): Response<List<AdminSiteDto>>

    @POST("admin/sites")
    suspend fun createAdminSite(
        @Body request: CreateSiteRequestDto
    ): Response<AdminSiteDto>

    @PATCH("admin/sites/{officeId}")
    suspend fun updateAdminSite(
        @Path("officeId") officeId: String,
        @Body request: UpdateSiteRequestDto
    ): Response<AdminSiteDto>

    @PATCH("admin/sites/{officeId}/deactivate")
    suspend fun deactivateAdminSite(
        @Path("officeId") officeId: String
    ): Response<AdminActionResponseDto>

    @PATCH("admin/sites/{officeId}/activate")
    suspend fun activateAdminSite(
        @Path("officeId") officeId: String
    ): Response<AdminActionResponseDto>

    @GET("admin/users")
    suspend fun getAdminUsers(): Response<List<AdminUserDto>>

    @POST("admin/users")
    suspend fun createAdminUser(
        @Body request: CreateUserRequestDto
    ): Response<AdminUserDto>

    @PATCH("admin/users/{userId}")
    suspend fun updateAdminUser(
        @Path("userId") userId: String,
        @Body request: UpdateUserRequestDto
    ): Response<AdminUserDto>

    @PATCH("admin/users/{userId}/site")
    suspend fun updateAdminUserSite(
        @Path("userId") userId: String,
        @Body request: UpdateUserSiteRequestDto
    ): Response<AdminUserDto>

    @PATCH("admin/users/{userId}/role")
    suspend fun updateAdminUserRole(
        @Path("userId") userId: String,
        @Body request: UpdateUserRoleRequestDto
    ): Response<AdminUserDto>

    @PATCH("admin/users/{userId}/password")
    suspend fun updateAdminUserPassword(
        @Path("userId") userId: String,
        @Body request: UpdateUserPasswordRequestDto
    ): Response<AdminUserDto>

    @DELETE("admin/users/{userId}")
    suspend fun deleteAdminUser(
        @Path("userId") userId: String
    ): Response<AdminActionResponseDto>

    @POST("admin/users/{userId}/photo/reset")
    suspend fun resetAdminUserPhoto(
        @Path("userId") userId: String
    ): Response<AdminActionResponseDto>

    // Field Tracking endpoints
    @POST("tracking/sessions/start")
    suspend fun startTrackingSession(
        @Body request: com.company.attendance.core.network.model.StartTrackingRequestDto
    ): Response<com.company.attendance.core.network.model.StartTrackingResponseDto>

    @POST("tracking/sessions/{id}/finish")
    suspend fun finishTrackingSession(
        @Path("id") sessionId: String,
        @Body request: com.company.attendance.core.network.model.FinishTrackingRequestDto
    ): Response<com.company.attendance.core.network.model.FinishTrackingResponseDto>

    @GET("tracking/sessions/my")
    suspend fun getMyTrackingSessions(): Response<List<com.company.attendance.core.network.model.ServerTrackingSessionDto>>

    @GET("tracking/sessions/{id}")
    suspend fun getTrackingSessionDetails(
        @Path("id") sessionId: String
    ): Response<com.company.attendance.core.network.model.ServerTrackingSessionDetailsDto>

    @GET("config/app-version")
    suspend fun getAppVersion(): Response<com.company.attendance.core.network.model.AppVersionDto>

    @POST("evidence/punches/{punchId}/upload-urls")
    suspend fun requestPunchEvidenceUploadUrls(
        @Path("punchId") punchId: String,
        @Body request: com.company.attendance.core.network.model.RequestPunchEvidenceUrlsDto
    ): Response<com.company.attendance.core.network.model.RequestPunchEvidenceUrlsResponseDto>

    @POST("evidence/punches/{punchId}/confirm")
    suspend fun confirmPunchEvidence(
        @Path("punchId") punchId: String,
        @Body request: com.company.attendance.core.network.model.ConfirmPunchEvidenceDto
    ): Response<com.company.attendance.core.network.model.ConfirmPunchEvidenceResponseDto>

    @POST("tracking/stops/{stopId}/photo/upload-url")
    suspend fun requestStopPhotoUploadUrl(
        @Path("stopId") stopId: String,
        @Body request: com.company.attendance.core.network.model.RequestStopPhotoUrlDto
    ): Response<com.company.attendance.core.network.model.RequestStopPhotoUrlResponseDto>

    @POST("tracking/stops/{stopId}/photo/confirm")
    suspend fun confirmStopPhoto(
        @Path("stopId") stopId: String,
        @Body request: com.company.attendance.core.network.model.ConfirmStopPhotoDto
    ): Response<com.company.attendance.core.network.model.ConfirmStopPhotoResponseDto>

    @GET("attendance/proxy/roster")
    suspend fun getProxyRoster(
        @Query("site_code") siteCode: String
    ): Response<com.company.attendance.core.network.model.ProxyRosterResponseDto>

    @POST("attendance/proxy/sync")
    suspend fun syncProxyPunches(
        @Body request: com.company.attendance.core.network.model.ProxySyncBatchRequestDto
    ): Response<SyncBatchResponseDto>
}
