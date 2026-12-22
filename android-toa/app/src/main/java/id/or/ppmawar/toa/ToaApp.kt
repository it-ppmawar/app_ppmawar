package id.or.ppmawar.toa

import android.app.Application
import androidx.appcompat.app.AppCompatDelegate
import id.or.ppmawar.toa.data.ToaPrefs

class ToaApp : Application() {

    override fun onCreate() {
        super.onCreate()
        val prefs = ToaPrefs(this)
        applyTheme(prefs.isDarkMode)
    }

    companion object {
        fun applyTheme(isDark: Boolean) {
            AppCompatDelegate.setDefaultNightMode(
                if (isDark) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
            )
        }
    }
}
