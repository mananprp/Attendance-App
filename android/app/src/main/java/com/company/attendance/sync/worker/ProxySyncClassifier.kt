package com.company.attendance.sync.worker

object ProxySyncClassifier {
    const val MAX_PROXY_RETRY_ATTEMPTS = 5
    const val CODE_SERVER_ERROR = "SERVER_ERROR"
    const val CODE_APP_UPDATE_REQUIRED = "APP_UPDATE_REQUIRED"
    const val CODE_INVALID_PAYLOAD = "INVALID_PAYLOAD"

    /**
     * Only SERVER_ERROR is retryable on per-item REJECTED responses.
     * Absent/null code (older server) and all other REJECTED codes are permanent.
     */
    fun isRetryableRejection(code: String?): Boolean {
        return code?.trim()?.equals(CODE_SERVER_ERROR, ignoreCase = true) == true
    }

    fun isRetryableHttpStatus(httpCode: Int): Boolean {
        return httpCode == 408 || httpCode == 429 || httpCode >= 500
    }
}
