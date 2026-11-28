package com.company.attendance.feature.tracking.ui

import android.graphics.Color as AndroidColor
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Map
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.company.attendance.core.database.entity.TrackingPointEntity
import com.company.attendance.core.database.entity.TrackingStopEntity
import com.company.attendance.design.theme.AppAccent
import com.company.attendance.design.theme.AppBorder
import com.company.attendance.design.theme.AppSecondaryText
import com.company.attendance.design.theme.AppSurface
import com.company.attendance.design.theme.AppTypographyTokens
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.BoundingBox
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import org.osmdroid.views.overlay.Polyline

/**
 * Splits chronological tracking points into contiguous polyline segments,
 * breaking at any point marked [TrackingPointEntity.isPausedGap].
 */
fun buildRouteSegments(points: List<TrackingPointEntity>): List<List<TrackingPointEntity>> {
    if (points.isEmpty()) return emptyList()
    val segments = mutableListOf<MutableList<TrackingPointEntity>>()
    var current = mutableListOf<TrackingPointEntity>()
    for (point in points) {
        if (point.isPausedGap && current.isNotEmpty()) {
            segments.add(current)
            current = mutableListOf()
        }
        current.add(point)
    }
    if (current.isNotEmpty()) {
        segments.add(current)
    }
    return segments
}

@Composable
fun TripRouteMap(
    points: List<TrackingPointEntity>,
    stops: List<TrackingStopEntity>,
    modifier: Modifier = Modifier
) {
    val validStops = remember(stops) {
        stops.filter { it.latitude != 0.0 || it.longitude != 0.0 }
    }

    if (points.isEmpty() && validStops.isEmpty()) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = AppSurface,
            border = BorderStroke(1.dp, AppBorder),
            modifier = modifier
                .fillMaxWidth()
                .height(160.dp)
        ) {
            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(16.dp)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(
                        imageVector = Icons.Outlined.Map,
                        contentDescription = null,
                        tint = AppSecondaryText,
                        modifier = Modifier.size(32.dp)
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "No route coordinates recorded for this trip.",
                        style = AppTypographyTokens.Caption,
                        color = AppSecondaryText
                    )
                }
            }
        }
        return
    }

    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val routeColor = AppAccent.toArgb()

    val mapView = remember {
        Configuration.getInstance().userAgentValue = context.packageName
        MapView(context).apply {
            setTileSource(TileSourceFactory.MAPNIK)
            setMultiTouchControls(true)
        }
    }

    DisposableEffect(lifecycleOwner, mapView) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> mapView.onResume()
                Lifecycle.Event.ON_PAUSE -> mapView.onPause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            mapView.onDetach()
        }
    }

    Surface(
        shape = RoundedCornerShape(16.dp),
        color = AppSurface,
        border = BorderStroke(1.dp, AppBorder),
        modifier = modifier
            .fillMaxWidth()
            .height(240.dp)
    ) {
        AndroidView(
            factory = { mapView },
            update = { view ->
                view.overlays.clear()

                val allGeoPoints = mutableListOf<GeoPoint>()
                val segments = buildRouteSegments(points)

                for (segment in segments) {
                    val geoPoints = segment.map { GeoPoint(it.latitude, it.longitude) }
                    allGeoPoints.addAll(geoPoints)
                    if (geoPoints.size >= 2) {
                        val polyline = Polyline(view).apply {
                            setPoints(geoPoints)
                            outlinePaint.color = routeColor
                            outlinePaint.strokeWidth = 10f
                        }
                        view.overlays.add(polyline)
                    }
                }

                if (points.isNotEmpty()) {
                    val startGeo = GeoPoint(points.first().latitude, points.first().longitude)
                    val endGeo = GeoPoint(points.last().latitude, points.last().longitude)
                    view.overlays.add(
                        Marker(view).apply {
                            position = startGeo
                            title = "Start"
                            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                        }
                    )
                    if (points.size > 1) {
                        view.overlays.add(
                            Marker(view).apply {
                                position = endGeo
                                title = "End"
                                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                            }
                        )
                    }
                }

                validStops.forEachIndexed { index, stop ->
                    val stopGeo = GeoPoint(stop.latitude, stop.longitude)
                    allGeoPoints.add(stopGeo)
                    view.overlays.add(
                        Marker(view).apply {
                            position = stopGeo
                            title = stop.stopName ?: "Stop ${index + 1}"
                            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                        }
                    )
                }

                if (allGeoPoints.isNotEmpty()) {
                    view.post {
                        if (allGeoPoints.size == 1) {
                            view.controller.setZoom(16.0)
                            view.controller.setCenter(allGeoPoints.first())
                        } else {
                            val box = BoundingBox.fromGeoPointsSafe(allGeoPoints)
                            view.zoomToBoundingBox(box, false, 64)
                        }
                    }
                }
                view.invalidate()
            },
            modifier = Modifier
                .fillMaxSize()
                .clip(RoundedCornerShape(16.dp))
        )
    }
}
