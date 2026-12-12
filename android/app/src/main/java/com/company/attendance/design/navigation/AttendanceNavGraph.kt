package com.company.attendance.design.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import com.company.attendance.core.model.PunchType
import com.company.attendance.design.gallery.ComponentGalleryScreen
import com.company.attendance.design.theme.AppBackground
import com.company.attendance.design.theme.AppTypographyTokens

/**
 * AttendanceNavGraph: Connects all app destinations and allows feature screens to be plugged in.
 */
@Composable
fun AttendanceNavGraph(
    navController: NavHostController,
    modifier: Modifier = Modifier,
    startDestination: String = Screen.Login.route,
    canUseTracking: Boolean = true,
    canMarkOthers: Boolean = false,
    loginScreen: (@Composable (onLoginSuccess: () -> Unit) -> Unit)? = null,
    onboardingScreen: (@Composable (onOnboardingComplete: () -> Unit) -> Unit)? = null,
    modelDownloadScreen: (@Composable (onDownloadComplete: () -> Unit) -> Unit)? = null,
    homeScreen: (@Composable (onNavigateToPunch: (PunchType) -> Unit, onNavigateToProfile: () -> Unit) -> Unit)? = null,
    punchCaptureScreen: (@Composable (punchType: PunchType, onCaptureComplete: () -> Unit) -> Unit)? = null,
    calendarScreen: (@Composable () -> Unit)? = null,
    profileSettingsScreen: (@Composable (onSignOut: () -> Unit, onNavigateToGallery: () -> Unit) -> Unit)? = null
) {
    NavHost(
        navController = navController,
        startDestination = startDestination,
        modifier = modifier
    ) {
        composable(Screen.Login.route) {
            if (loginScreen != null) {
                loginScreen {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Login.route) { inclusive = true }
                    }
                }
            } else {
                com.company.attendance.feature.auth.LoginScreen(
                    onNavigateToHome = {
                        navController.navigate(Screen.Home.route) {
                            popUpTo(Screen.Login.route) { inclusive = true }
                        }
                    },
                    onNavigateToOnboarding = {
                        navController.navigate(Screen.OnboardingWizard.route) {
                            popUpTo(Screen.Login.route) { inclusive = true }
                        }
                    }
                )
            }
        }

        composable(Screen.OnboardingWizard.route) {
            if (onboardingScreen != null) {
                onboardingScreen {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(0) { inclusive = true }
                    }
                }
            } else {
                com.company.attendance.feature.onboarding.OnboardingScreen(
                    onOnboardingComplete = {
                        navController.navigate(Screen.Home.route) {
                            popUpTo(0) { inclusive = true }
                        }
                    }
                )
            }
        }

        composable(Screen.ModelDownload.route) {
            if (modelDownloadScreen != null) {
                modelDownloadScreen {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.ModelDownload.route) { inclusive = true }
                    }
                }
            } else {
                PlaceholderScreen(
                    title = "Model Download Screen",
                    onAction = {
                        navController.navigate(Screen.Home.route)
                    }
                )
            }
        }

        composable(Screen.Home.route) {
            if (homeScreen != null) {
                homeScreen(
                    onNavigateToPunch = { punchType ->
                        navController.navigate(Screen.PunchCapture.createRoute(punchType))
                    },
                    onNavigateToProfile = {
                        navController.navigate(Screen.ProfileSettings.route)
                    }
                )
            } else {
                com.company.attendance.feature.punch.HomeScreen(
                    onNavigateToPunchCapture = { punchType, locationType, lat, lng, dist ->
                        navController.navigate(Screen.PunchCapture.createRoute(punchType, locationType, lat, lng, dist))
                    },
                    onNavigateToProfile = {
                        navController.navigate(Screen.ProfileSettings.route)
                    },
                    onNavigateToOnboarding = {
                        navController.navigate(Screen.OnboardingWizard.route)
                    }
                )
            }
        }

        composable(
            route = Screen.PunchCapture.route,
            arguments = Screen.PunchCapture.arguments,
            enterTransition = {
                slideInVertically(
                    initialOffsetY = { fullHeight -> fullHeight },
                    animationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing)
                ) + fadeIn(animationSpec = tween(200))
            },
            exitTransition = {
                slideOutVertically(
                    targetOffsetY = { fullHeight -> fullHeight },
                    animationSpec = tween(durationMillis = 300, easing = FastOutLinearInEasing)
                ) + fadeOut(animationSpec = tween(200))
            },
            popEnterTransition = {
                fadeIn(animationSpec = tween(200))
            },
            popExitTransition = {
                slideOutVertically(
                    targetOffsetY = { fullHeight -> fullHeight },
                    animationSpec = tween(durationMillis = 300, easing = FastOutLinearInEasing)
                ) + fadeOut(animationSpec = tween(200))
            }
        ) { backStackEntry ->
            val punchTypeName = backStackEntry.arguments?.getString(Screen.ARG_PUNCH_TYPE) ?: PunchType.IN.name
            val locationType = backStackEntry.arguments?.getString(Screen.ARG_LOCATION_TYPE) ?: "OFFICE"
            val lat = backStackEntry.arguments?.getString(Screen.ARG_LAT)?.toDoubleOrNull() ?: 0.0
            val lng = backStackEntry.arguments?.getString(Screen.ARG_LNG)?.toDoubleOrNull() ?: 0.0
            val dist = backStackEntry.arguments?.getString(Screen.ARG_DIST)?.toFloatOrNull() ?: 0.0f
            val isProxy = backStackEntry.arguments?.getBoolean(Screen.ARG_IS_PROXY) ?: false
            val targetUserId = backStackEntry.arguments?.getString(Screen.ARG_TARGET_USER_ID) ?: ""
            val targetUserName = backStackEntry.arguments?.getString(Screen.ARG_TARGET_USER_NAME) ?: ""
            val targetSiteCode = backStackEntry.arguments?.getString(Screen.ARG_TARGET_SITE_CODE) ?: ""
            val punchType = runCatching { PunchType.valueOf(punchTypeName) }.getOrDefault(PunchType.IN)

            if (punchCaptureScreen != null) {
                punchCaptureScreen(punchType) {
                    navController.popBackStack()
                }
            } else {
                com.company.attendance.feature.punch.capture.PunchCaptureScreen(
                    punchType = punchType,
                    latitude = lat,
                    longitude = lng,
                    distanceMeters = dist,
                    locationType = locationType,
                    isProxy = isProxy,
                    targetUserId = targetUserId,
                    targetUserName = targetUserName,
                    targetSiteCode = targetSiteCode,
                    onCaptureComplete = {
                        navController.popBackStack()
                    }
                )
            }
        }

        composable(Screen.Calendar.route) {
            if (calendarScreen != null) {
                calendarScreen()
            } else {
                com.company.attendance.feature.calendar.CalendarScreen()
            }
        }

        composable(Screen.Tracker.route) {
            if (!canUseTracking) {
                androidx.compose.runtime.LaunchedEffect(Unit) {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Home.route) { inclusive = false }
                        launchSingleTop = true
                    }
                }
            } else {
                com.company.attendance.feature.tracker.TrackerScreen()
            }
        }

        composable(Screen.ProfileSettings.route) {
            val context = androidx.compose.ui.platform.LocalContext.current
            val performSignOutRestart = {
                val intent = android.content.Intent(context, com.company.attendance.MainActivity::class.java).apply {
                    flags = android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK
                }
                context.startActivity(intent)
            }

            if (profileSettingsScreen != null) {
                profileSettingsScreen(
                    onSignOut = performSignOutRestart,
                    onNavigateToGallery = {
                        navController.navigate(Screen.ComponentGallery.route)
                    }
                )
            } else {
                com.company.attendance.feature.auth.profile.ProfileScreen(
                    onSignOut = performSignOutRestart,
                    onNavigateToGallery = {
                        navController.navigate(Screen.ComponentGallery.route)
                    },
                    onNavigateToAdminPanel = {
                        navController.navigate(Screen.AdminPanel.route)
                    },
                    onNavigateToShiftsManpower = {
                        navController.navigate(Screen.ShiftsManpower.route)
                    },
                    onNavigateToProxyMarkAttendance = {
                        navController.navigate(Screen.ProxyMarkAttendance.route)
                    }
                )
            }
        }

        composable(Screen.AdminPanel.route) {
            com.company.attendance.feature.admin.AdminScreen(
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(Screen.ShiftsManpower.route) {
            com.company.attendance.feature.shifts.ShiftsManpowerScreen(
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }

        composable(Screen.ProxyMarkAttendance.route) {
            if (!canMarkOthers) {
                androidx.compose.runtime.LaunchedEffect(Unit) {
                    navController.navigate(Screen.Home.route) {
                        popUpTo(Screen.Home.route) { inclusive = false }
                        launchSingleTop = true
                    }
                }
            } else {
                com.company.attendance.feature.proxy.ProxyMarkAttendanceScreen(
                    showBackButton = false,
                    onBack = { navController.popBackStack() },
                    onLaunchCapture = { punchType, targetUserId, targetUserName, targetSiteCode, locationType, lat, lng, dist ->
                        navController.navigate(
                            Screen.PunchCapture.createRoute(
                                punchType = punchType,
                                locationType = locationType,
                                latitude = lat,
                                longitude = lng,
                                distanceMeters = dist,
                                isProxy = true,
                                targetUserId = targetUserId,
                                targetUserName = targetUserName,
                                targetSiteCode = targetSiteCode
                            )
                        )
                    }
                )
            }
        }

        composable(Screen.ComponentGallery.route) {
            ComponentGalleryScreen(
                onNavigateBack = {
                    navController.popBackStack()
                }
            )
        }
    }
}

@Composable
private fun PlaceholderScreen(
    title: String,
    onAction: (() -> Unit)? = null,
    actionLabel: String = "Continue"
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(AppBackground),
        contentAlignment = Alignment.Center
    ) {
        androidx.compose.foundation.layout.Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
            modifier = Modifier.padding(com.company.attendance.design.theme.AppDimensions.ScreenPadding)
        ) {
            Text(
                text = title,
                style = AppTypographyTokens.Title
            )
            if (onAction != null) {
                androidx.compose.foundation.layout.Spacer(
                    modifier = Modifier.height(com.company.attendance.design.theme.AppDimensions.Spacing16)
                )
                com.company.attendance.design.components.PrimaryButton(
                    text = actionLabel,
                    onClick = onAction
                )
            }
        }
    }
}
