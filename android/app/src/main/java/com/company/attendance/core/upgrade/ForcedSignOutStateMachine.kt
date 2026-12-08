package com.company.attendance.core.upgrade

interface LifecyclePrefsStore {
    fun getLastRunVersionCode(): Int?
    fun setLastRunVersionCode(versionCode: Int)
    fun isPendingForcedSignOut(): Boolean
    fun setPendingForcedSignOut(pending: Boolean)
    fun getForcedSignOutMessage(): String?
    fun setForcedSignOutMessage(message: String?)
}

interface PendingDataSyncDelegate {
    fun hasSession(): Boolean
    suspend fun countRemainingUnsynced(): Int
    suspend fun syncAllPendingData()
    suspend fun performFullLogout()
}

sealed interface ForcedSignOutOutcome {
    data object NO_ACTION : ForcedSignOutOutcome
    data class PENDING_OFFLINE_OR_PARTIAL(val remainingCount: Int) : ForcedSignOutOutcome
    data class SIGNED_OUT(val message: String) : ForcedSignOutOutcome
}

class ForcedSignOutStateMachine(
    private val store: LifecyclePrefsStore,
    private val delegate: PendingDataSyncDelegate
) {
    suspend fun evaluateAndProcess(currentVersionCode: Int): ForcedSignOutOutcome {
        val lastVersion = store.getLastRunVersionCode()
        val hasSession = delegate.hasSession()

        if (lastVersion == null) {
            store.setLastRunVersionCode(currentVersionCode)
            store.setPendingForcedSignOut(false)
            return ForcedSignOutOutcome.NO_ACTION
        }

        if (!hasSession) {
            if (lastVersion != currentVersionCode) {
                store.setLastRunVersionCode(currentVersionCode)
            }
            store.setPendingForcedSignOut(false)
            return ForcedSignOutOutcome.NO_ACTION
        }

        if (lastVersion != currentVersionCode) {
            store.setPendingForcedSignOut(true)
        }

        if (!store.isPendingForcedSignOut()) {
            return ForcedSignOutOutcome.NO_ACTION
        }

        var remaining = delegate.countRemainingUnsynced()
        if (remaining > 0) {
            runCatching { delegate.syncAllPendingData() }
            remaining = delegate.countRemainingUnsynced()
        }

        if (remaining > 0) {
            return ForcedSignOutOutcome.PENDING_OFFLINE_OR_PARTIAL(remaining)
        }

        delegate.performFullLogout()
        store.setLastRunVersionCode(currentVersionCode)
        store.setPendingForcedSignOut(false)
        store.setForcedSignOutMessage(FORCED_SIGNOUT_MESSAGE)
        return ForcedSignOutOutcome.SIGNED_OUT(FORCED_SIGNOUT_MESSAGE)
    }

    companion object {
        const val FORCED_SIGNOUT_MESSAGE = "App updated, please sign in again"
    }
}
