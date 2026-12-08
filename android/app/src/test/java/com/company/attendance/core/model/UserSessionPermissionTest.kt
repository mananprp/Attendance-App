package com.company.attendance.core.model

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UserSessionPermissionTest {

    private fun session(role: String, perms: Set<String>): UserSession = UserSession(
        userId = "U1",
        displayName = "Test",
        token = "tok",
        role = role,
        siteCode = "SITE1",
        photoChangeUsed = false,
        hasPhoto = true,
        permissions = perms
    )

    @Test
    fun `employee without tracking_use does not have tracker or admin permission`() {
        val emp = session("EMPLOYEE", emptySet())
        assertFalse(emp.hasPermission("tracking.use"))
        assertFalse(emp.hasPermission("app.admin_panel"))
        assertFalse(emp.hasPermission("roaming.punch"))
    }

    @Test
    fun `supervisor with tracking_use and roaming_punch has expected permissions`() {
        val sup = session("SUPERVISOR", setOf("tracking.use", "roaming.punch", "users.manage"))
        assertTrue(sup.hasPermission("tracking.use"))
        assertTrue(sup.hasPermission("roaming.punch"))
        assertFalse(sup.hasPermission("app.admin_panel"))
    }

    @Test
    fun `super admin implicitly has all permissions`() {
        val sa = session("SUPER_ADMIN", emptySet())
        assertTrue(sa.hasPermission("tracking.use"))
        assertTrue(sa.hasPermission("app.admin_panel"))
        assertTrue(sa.hasPermission("roaming.punch"))
    }
}
