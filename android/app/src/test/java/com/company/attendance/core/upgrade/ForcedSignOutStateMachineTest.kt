package com.company.attendance.core.upgrade

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ForcedSignOutStateMachineTest {

    private class FakeStore(
        var lastVersion: Int? = null,
        var pending: Boolean = false,
        var message: String? = null
    ) : LifecyclePrefsStore {
        override fun getLastRunVersionCode(): Int? = lastVersion
        override fun setLastRunVersionCode(versionCode: Int) { lastVersion = versionCode }
        override fun isPendingForcedSignOut(): Boolean = pending
        override fun setPendingForcedSignOut(pending: Boolean) { this.pending = pending }
        override fun getForcedSignOutMessage(): String? = message
        override fun setForcedSignOutMessage(message: String?) { this.message = message }
    }

    private class FakeDelegate(
        var sessionActive: Boolean = true,
        var unsyncedCount: Int = 0,
        var syncStepDecrease: Int = 0
    ) : PendingDataSyncDelegate {
        var syncCalls = 0
        var logoutCalls = 0

        override fun hasSession(): Boolean = sessionActive
        override suspend fun countRemainingUnsynced(): Int = unsyncedCount
        override suspend fun syncAllPendingData() {
            syncCalls++
            unsyncedCount = (unsyncedCount - syncStepDecrease).coerceAtLeast(0)
        }
        override suspend fun performFullLogout() {
            logoutCalls++
            sessionActive = false
        }
    }

    @Test
    fun `fresh install records version without sign out`() = runBlocking {
        val store = FakeStore(lastVersion = null)
        val delegate = FakeDelegate(sessionActive = false)
        val sm = ForcedSignOutStateMachine(store, delegate)

        val outcome = sm.evaluateAndProcess(currentVersionCode = 3)
        assertEquals(ForcedSignOutOutcome.NO_ACTION, outcome)
        assertEquals(3, store.lastVersion)
        assertFalse(store.pending)
        assertEquals(0, delegate.logoutCalls)
    }

    @Test
    fun `update with session and no pending data signs out immediately`() = runBlocking {
        val store = FakeStore(lastVersion = 2)
        val delegate = FakeDelegate(sessionActive = true, unsyncedCount = 0)
        val sm = ForcedSignOutStateMachine(store, delegate)

        val outcome = sm.evaluateAndProcess(currentVersionCode = 3)
        assertEquals(
            ForcedSignOutOutcome.SIGNED_OUT(ForcedSignOutStateMachine.FORCED_SIGNOUT_MESSAGE),
            outcome
        )
        assertEquals(1, delegate.logoutCalls)
        assertFalse(delegate.sessionActive)
        assertEquals(3, store.lastVersion)
        assertFalse(store.pending)
        assertEquals(ForcedSignOutStateMachine.FORCED_SIGNOUT_MESSAGE, store.message)
    }

    @Test
    fun `offline update keeps session and pending flag without losing data`() = runBlocking {
        val store = FakeStore(lastVersion = 2)
        val delegate = FakeDelegate(sessionActive = true, unsyncedCount = 2, syncStepDecrease = 0)
        val sm = ForcedSignOutStateMachine(store, delegate)

        val outcome = sm.evaluateAndProcess(currentVersionCode = 3)
        assertEquals(ForcedSignOutOutcome.PENDING_OFFLINE_OR_PARTIAL(2), outcome)
        assertTrue(delegate.sessionActive)
        assertEquals(0, delegate.logoutCalls)
        assertTrue(store.pending)
        assertEquals(2, store.lastVersion)
        assertNull(store.message)
    }

    @Test
    fun `partial sync keeps session then completes sign out after retry succeeds`() = runBlocking {
        val store = FakeStore(lastVersion = 2)
        val delegate = FakeDelegate(sessionActive = true, unsyncedCount = 2, syncStepDecrease = 1)
        val sm = ForcedSignOutStateMachine(store, delegate)

        // First attempt: 2 -> 1 remaining
        val first = sm.evaluateAndProcess(currentVersionCode = 3)
        assertEquals(ForcedSignOutOutcome.PENDING_OFFLINE_OR_PARTIAL(1), first)
        assertTrue(delegate.sessionActive)
        assertTrue(store.pending)

        // Second attempt (e.g. after reconnect or process restart): 1 -> 0 remaining -> full logout
        val second = sm.evaluateAndProcess(currentVersionCode = 3)
        assertEquals(
            ForcedSignOutOutcome.SIGNED_OUT(ForcedSignOutStateMachine.FORCED_SIGNOUT_MESSAGE),
            second
        )
        assertFalse(delegate.sessionActive)
        assertFalse(store.pending)
        assertEquals(3, store.lastVersion)
    }
}
