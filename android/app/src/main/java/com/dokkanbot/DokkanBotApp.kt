package com.dokkanbot

import android.app.Application
import com.google.android.material.color.DynamicColors

class DokkanBotApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Colores de Material You (sacados del fondo de pantalla) en Android 12 o superior.
        DynamicColors.applyToActivitiesIfAvailable(this)
    }
}
