package id.or.ppmawar.toa.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.recyclerview.widget.LinearLayoutManager
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import id.or.ppmawar.toa.BuildConfig
import id.or.ppmawar.toa.R
import id.or.ppmawar.toa.ToaApp
import id.or.ppmawar.toa.data.ConnectionStatus
import id.or.ppmawar.toa.data.ToaApiClient
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.data.ToaServiceSnapshot
import id.or.ppmawar.toa.data.ToaUser
import id.or.ppmawar.toa.databinding.ActivityMainBinding
import id.or.ppmawar.toa.receiver.WatchdogReceiver
import id.or.ppmawar.toa.service.ToaForegroundService
import id.or.ppmawar.toa.service.ToaServiceState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var prefs: ToaPrefs
    private val callLogAdapter = CallLogAdapter()

    private val requestNotifPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        updateReadinessUi()
        if (!granted) {
            Toast.makeText(
                this,
                "Izin notifikasi dibutuhkan agar layanan siaga tetap terlihat dan stabil.",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = ToaPrefs(this)

        if (!prefs.isLoggedIn()) {
            startActivity(Intent(this, LoginActivity::class.java))
            finish()
            return
        }

        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        applySystemBarAppearance()

        ViewCompat.setOnApplyWindowInsetsListener(binding.mainRoot) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        setupViews()
        bindControls()
        observeServiceState()
        refreshServerData()

        // Pastikan service kembali hidup jika sebelumnya user mengaktifkan Siaga TOA
        if (prefs.serviceEnabled && !ToaForegroundService.isRunning) {
            sendServiceAction(ToaForegroundService.ACTION_START)
        }
    }

    override fun onResume() {
        super.onResume()
        updateReadinessUi()
    }

    private fun setupViews() {
        binding.rvCallLogs.layoutManager = LinearLayoutManager(this)
        binding.rvCallLogs.adapter = callLogAdapter

        updateSubtitleViews(prefs.user)
        updateThemeButtonIcon()
        updateAsramaCard()
        updateReadinessUi()

        binding.tvFooterInfo.text = "ID: ${prefs.deviceId} · v${BuildConfig.VERSION_NAME}"

        // Inisialisasi nilai slider kelipatan 5 agar Material Slider bebas exception
        val volStep = ((prefs.volume * 100f) / 5f).roundToInt().coerceIn(0, 20) * 5
        binding.sliderVolume.value = volStep.toFloat()
        binding.tvVolumeValue.text = "$volStep%"

        val speedStep = ((prefs.speechRate * 100f) / 5f).roundToInt().coerceIn(12, 26) * 5
        binding.sliderSpeed.value = speedStep.toFloat()
        binding.tvSpeedValue.text = String.format("%.2fx", speedStep / 100f)

        val checkedVoiceBtn = when (prefs.voiceOverride) {
            "pria" -> R.id.btnVoiceMale
            "wanita" -> R.id.btnVoiceFemale
            else -> R.id.btnVoiceAuto
        }
        binding.toggleVoice.check(checkedVoiceBtn)

        binding.swRingChime.isChecked = prefs.ringChime
        binding.swBtKeepAlive.isChecked = prefs.btKeepAlive
        binding.swAutoBoot.isChecked = prefs.autoStartOnBoot
        binding.swAggressiveDoze.isChecked = prefs.aggressiveDozeMode
        binding.swAutoBoost.isChecked = prefs.autoBoostVolume
        binding.swAlarmStream.isChecked = prefs.useAlarmStream
    }

    private fun bindControls() {
        binding.btnLogout.setOnClickListener {
            confirmLogout()
        }

        binding.btnThemeToggle.setOnClickListener {
            val nextDark = !prefs.isDarkMode
            prefs.isDarkMode = nextDark
            ToaApp.applyTheme(nextDark)
        }

        binding.wifiBadgeContainer.setOnClickListener {
            val snap = ToaServiceState.snapshot.value
            val active = snap.serviceRunning || prefs.serviceEnabled
            when {
                !active -> Toast.makeText(this, "Siaga TOA belum aktif. Tekan Aktifkan Siaga TOA.", Toast.LENGTH_SHORT).show()
                snap.connectionStatus == ConnectionStatus.ONLINE -> Toast.makeText(this, "Koneksi TOA Online.", Toast.LENGTH_SHORT).show()
                else -> {
                    sendServiceAction(ToaForegroundService.ACTION_RECONNECT)
                    Toast.makeText(this, "Menyambungkan ulang ke server TOA...", Toast.LENGTH_SHORT).show()
                }
            }
        }

        binding.btnToggleService.setOnClickListener {
            val currentlyActive = prefs.serviceEnabled || ToaForegroundService.isRunning
            if (currentlyActive) {
                sendServiceAction(ToaForegroundService.ACTION_STOP)
            } else {
                ensureNotificationPermissionPrompt()
                prefs.serviceEnabled = true
                sendServiceAction(ToaForegroundService.ACTION_START)
            }
        }

        binding.btnSkipCall.setOnClickListener {
            sendServiceAction(ToaForegroundService.ACTION_SKIP_CURRENT)
        }

        binding.cardAsrama.setOnClickListener {
            openAsramaPicker()
        }

        binding.rowBattery.setOnClickListener {
            requestIgnoreBatteryOptimization()
        }

        binding.rowNotification.setOnClickListener {
            ensureNotificationPermissionPrompt(openSettingsIfDenied = true)
        }

        binding.rowExactAlarm.setOnClickListener {
            requestExactAlarmPermission()
        }

        binding.rowOemTips.setOnClickListener {
            showOemPersistenceTipsDialog()
        }

        binding.sliderVolume.addOnChangeListener { _, value, fromUser ->
            val pct = value.roundToInt()
            binding.tvVolumeValue.text = "$pct%"
            if (fromUser) {
                prefs.volume = pct / 100f
            }
        }

        binding.sliderSpeed.addOnChangeListener { _, value, fromUser ->
            val rate = value / 100f
            binding.tvSpeedValue.text = String.format("%.2fx", rate)
            if (fromUser) {
                prefs.speechRate = rate
            }
        }

        binding.toggleVoice.addOnButtonCheckedListener { _, checkedId, isChecked ->
            if (!isChecked) return@addOnButtonCheckedListener
            prefs.voiceOverride = when (checkedId) {
                R.id.btnVoiceMale -> "pria"
                R.id.btnVoiceFemale -> "wanita"
                else -> "auto"
            }
        }

        binding.swRingChime.setOnCheckedChangeListener { _, checked ->
            prefs.ringChime = checked
        }

        binding.swBtKeepAlive.setOnCheckedChangeListener { _, checked ->
            prefs.btKeepAlive = checked
            if (ToaForegroundService.isRunning && prefs.serviceEnabled) {
                sendServiceAction(ToaForegroundService.ACTION_RECONNECT)
            }
        }

        binding.swAutoBoot.setOnCheckedChangeListener { _, checked ->
            prefs.autoStartOnBoot = checked
        }

        binding.swAggressiveDoze.setOnCheckedChangeListener { _, checked ->
            prefs.aggressiveDozeMode = checked
            if (prefs.serviceEnabled && prefs.isLoggedIn()) {
                WatchdogReceiver.schedulePeriodic(this)
                sendServiceAction(ToaForegroundService.ACTION_RECONNECT)
            }
        }

        binding.swAutoBoost.setOnCheckedChangeListener { _, checked ->
            prefs.autoBoostVolume = checked
        }

        binding.swAlarmStream.setOnCheckedChangeListener { _, checked ->
            prefs.useAlarmStream = checked
        }

        binding.btnTestAudio.setOnClickListener {
            ensureNotificationPermissionPrompt()
            sendServiceAction(ToaForegroundService.ACTION_TEST_AUDIO)
            Toast.makeText(this, "Memutar tes suara & bel TOA...", Toast.LENGTH_SHORT).show()
        }

        binding.btnRefreshLogs.setOnClickListener {
            fetchTodayCalls()
            if (ToaForegroundService.isRunning && prefs.serviceEnabled) {
                sendServiceAction(ToaForegroundService.ACTION_SYNC_BELLS)
            }
        }

        binding.btnCopyLogs.setOnClickListener {
            val snap = ToaServiceState.snapshot.value
            val report = buildString {
                appendLine("PpMawar TOA v${BuildConfig.VERSION_NAME} (${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE})")
                appendLine("DeviceID: ${prefs.deviceId} | Asrama: ${prefs.selectedAsrama.ifBlank { "Semua" }}")
                appendLine("Status: ${snap.connectionStatus} | Poll: ${snap.lastPollTime} | MediaSession: ${snap.mediaSessionActive} | Doze: ${snap.dozeActive}")
                appendLine("Bell: ${snap.nextBellTime.ifBlank { "-" }} ${snap.nextBellLabel} (${snap.todayBellCount} hari ini, sync ${snap.lastBellSyncTime})")
                appendLine("ExactAlarm: ${WatchdogReceiver.canUseExactAlarm(this@MainActivity)} | AggressiveDoze: ${prefs.aggressiveDozeMode}")
                appendLine("---")
                snap.diagnosticLogs.forEach { appendLine(it) }
            }
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("PpMawar TOA Log", report))
            Toast.makeText(this, "Log diagnostik disalin.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun observeServiceState() {
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch {
                    ToaServiceState.snapshot.collect { snap ->
                        renderSnapshot(snap)
                    }
                }
                launch {
                    ToaServiceState.recentCalls.collect { logs ->
                        callLogAdapter.submitList(logs)
                        binding.tvEmptyLogs.visibility = if (logs.isEmpty()) View.VISIBLE else View.GONE
                    }
                }
            }
        }
    }

    private fun renderSnapshot(snap: ToaServiceSnapshot) {
        val active = snap.serviceRunning || prefs.serviceEnabled

        // Active broadcast banner
        val call = snap.activeCall
        if (call != null) {
            binding.cardActiveBroadcast.visibility = View.VISIBLE
            binding.tvActiveSantri.text = call.santriNama
            binding.tvActiveMeta.text = listOf(
                call.namaKamar,
                call.namaAsrama,
                call.tujuan.takeIf { it.isNotBlank() }?.let { "Menuju $it" }
            ).filterNotNull().filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Pengumuman TOA" }
            binding.tvActiveText.text = call.teksPanggilan
        } else {
            binding.cardActiveBroadcast.visibility = View.GONE
        }

        // Status pill & hero
        when {
            !active -> {
                setPill("Mati", R.drawable.bg_topbar_pill_amber, R.color.topbar_pill_amber_text)
                setWifiStatus(connected = false, tintColorRes = R.color.status_amber)
                binding.heroBadge.setBackgroundResource(R.drawable.bg_circle_muted)
                binding.tvHeroTitle.text = "Siaga TOA Belum Aktif"
                binding.tvHeroDesc.text = "Aktifkan agar panggilan tetap berbunyi meski layar mati atau aplikasi ditutup dari Recent Apps."
                binding.btnToggleService.text = "Aktifkan Siaga TOA"
                binding.btnToggleService.backgroundTintList =
                    ContextCompat.getColorStateList(this, R.color.brand_orange)
            }
            snap.connectionStatus == ConnectionStatus.ONLINE -> {
                setPill("Online", R.drawable.bg_topbar_pill_emerald, R.color.topbar_pill_emerald_text)
                setWifiStatus(connected = true, tintColorRes = R.color.status_emerald)
                binding.heroBadge.setBackgroundResource(R.drawable.bg_circle_emerald)
                binding.tvHeroTitle.text = if (call != null) "Menyiarkan Panggilan..." else "Siaga TOA Aktif 24 Jam"
                val btNote = if (snap.btKeepAliveActive) "Bluetooth Keep-Alive aktif." else "Menunggu panggilan masuk."
                val bellNote = if (snap.nextBellTime.isNotBlank()) " Bell berikutnya: ${snap.nextBellTime} (${snap.nextBellLabel})." else ""
                binding.tvHeroDesc.text = "Terhubung ke server (${prefs.selectedAsrama.ifBlank { "Semua Asrama" }}). $btNote$bellNote"
                binding.btnToggleService.text = "Hentikan Siaga TOA"
                binding.btnToggleService.backgroundTintList =
                    ContextCompat.getColorStateList(this, R.color.status_red)
            }
            snap.connectionStatus == ConnectionStatus.OFFLINE -> {
                setPill("Offline", R.drawable.bg_topbar_pill_red, R.color.topbar_pill_red_text)
                setWifiStatus(connected = false, tintColorRes = R.color.status_red)
                binding.heroBadge.setBackgroundResource(R.drawable.bg_circle_orange)
                binding.tvHeroTitle.text = "Menunggu Internet"
                binding.tvHeroDesc.text = "Layanan tetap siaga dan akan otomatis tersambung begitu jaringan pulih."
                binding.btnToggleService.text = "Hentikan Siaga TOA"
                binding.btnToggleService.backgroundTintList =
                    ContextCompat.getColorStateList(this, R.color.status_red)
            }
            snap.connectionStatus == ConnectionStatus.AUTH_ERROR -> {
                setPill("Auth Error", R.drawable.bg_topbar_pill_red, R.color.topbar_pill_red_text)
                setWifiStatus(connected = false, tintColorRes = R.color.status_red)
                binding.heroBadge.setBackgroundResource(R.drawable.bg_circle_orange)
                binding.tvHeroTitle.text = "Sesi Login Berakhir"
                binding.tvHeroDesc.text = "Silakan tekan tombol keluar di kiri bawah lalu login ulang."
                binding.btnToggleService.text = "Hentikan Siaga TOA"
                binding.btnToggleService.backgroundTintList =
                    ContextCompat.getColorStateList(this, R.color.status_red)
            }
            else -> {
                setPill("Menyambung...", R.drawable.bg_topbar_pill_amber, R.color.topbar_pill_amber_text)
                setWifiStatus(connected = true, tintColorRes = R.color.status_amber)
                binding.heroBadge.setBackgroundResource(R.drawable.bg_circle_orange)
                binding.tvHeroTitle.text = "Menghubungkan ke Server..."
                binding.tvHeroDesc.text = "Mempertahankan koneksi real-time ke server TOA PpMawar."
                binding.btnToggleService.text = "Hentikan Siaga TOA"
                binding.btnToggleService.backgroundTintList =
                    ContextCompat.getColorStateList(this, R.color.status_red)
            }
        }

        if (snap.lastError.isNotBlank() && active) {
            binding.tvErrorBanner.text = snap.lastError
            binding.tvErrorBanner.visibility = View.VISIBLE
        } else {
            binding.tvErrorBanner.visibility = View.GONE
        }

        binding.tvStatQueue.text = snap.queueSize.toString()
        binding.tvStatPlayed.text = snap.totalPlayedSession.toString()
        binding.tvStatHeartbeat.text = snap.lastHeartbeatTime

        val msLabel = if (snap.mediaSessionActive) "Aktif" else "Mati"
        val dozeLabel = if (snap.dozeActive) "Tidur" else "Bangun"
        val bellSummary = if (snap.nextBellTime.isNotBlank()) " · Bell: ${snap.nextBellTime} (${snap.todayBellCount}/hr)" else " · Bell: ${snap.todayBellCount}/hr"
        binding.tvDiagSummary.text = "Poll: ${snap.lastPollTime} · MediaSession: $msLabel · Doze: $dozeLabel$bellSummary"
        binding.tvDiagLogs.text = if (snap.diagnosticLogs.isEmpty()) {
            "Belum ada aktivitas."
        } else {
            snap.diagnosticLogs.joinToString("\n")
        }
    }

    private fun setPill(text: String, bgRes: Int, colorRes: Int) {
        binding.tvStatusPill.text = text
        binding.tvStatusPill.setBackgroundResource(bgRes)
        binding.tvStatusPill.setTextColor(ContextCompat.getColor(this, colorRes))
    }

    private fun setWifiStatus(connected: Boolean, tintColorRes: Int) {
        binding.ivWifiStatus.setImageResource(
            if (connected) R.drawable.ic_wifi else R.drawable.ic_wifi_off
        )
        binding.ivWifiStatus.setColorFilter(ContextCompat.getColor(this, tintColorRes))
    }

    private fun updateSubtitleViews(user: ToaUser?) {
        val displayName = user?.nama?.ifBlank { user.username } ?: "Petugas TOA"
        val roleLabel = user?.role?.let(::formatRoleLabel).orEmpty()
        binding.tvSubtitleName.text = displayName
        if (roleLabel.isNotBlank()) {
            binding.tvSubtitleRole.text = roleLabel
            binding.tvSubtitleRole.visibility = View.VISIBLE
        } else {
            binding.tvSubtitleRole.visibility = View.GONE
        }
    }

    private fun formatRoleLabel(rawRole: String): String {
        return rawRole.split('_')
            .filter { it.isNotBlank() }
            .joinToString(" ") { part ->
                part.lowercase().replaceFirstChar { it.uppercase() }
            }
    }

    private fun updateThemeButtonIcon() {
        val isDark = prefs.isDarkMode
        binding.btnThemeToggle.setImageResource(if (isDark) R.drawable.ic_sun else R.drawable.ic_moon)
        binding.btnThemeToggle.contentDescription = if (isDark) "Ganti ke mode terang" else "Ganti ke mode gelap"
    }

    private fun applySystemBarAppearance() {
        @Suppress("DEPRECATION")
        window.statusBarColor = ContextCompat.getColor(this, R.color.topbar_status_bar)
        @Suppress("DEPRECATION")
        window.navigationBarColor = ContextCompat.getColor(this, R.color.bg_surface)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = !prefs.isDarkMode
        }
    }

    private fun updateAsramaCard() {
        val locked = prefs.user?.lockedAsrama.orEmpty()
        val selected = prefs.selectedAsrama.ifBlank { "Semua Asrama" }
        binding.tvSelectedAsrama.text = selected
        if (locked.isNotBlank()) {
            binding.tvAsramaAction.text = "Terkunci"
            binding.tvAsramaAction.setBackgroundResource(R.drawable.bg_pill_emerald)
            binding.tvAsramaAction.setTextColor(ContextCompat.getColor(this, R.color.status_emerald))
        } else {
            binding.tvAsramaAction.text = "Pilih"
            binding.tvAsramaAction.setBackgroundResource(R.drawable.bg_pill_amber)
            binding.tvAsramaAction.setTextColor(ContextCompat.getColor(this, R.color.status_amber))
        }
    }

    private fun openAsramaPicker() {
        val locked = prefs.user?.lockedAsrama.orEmpty()
        if (locked.isNotBlank()) {
            Toast.makeText(this, "Akun ini dikunci khusus untuk $locked.", Toast.LENGTH_SHORT).show()
            return
        }
        val options = (listOf("Semua Asrama") + prefs.asramaList).distinct()
        val currentLabel = prefs.selectedAsrama.ifBlank { "Semua Asrama" }
        val checkedIdx = options.indexOf(currentLabel).coerceAtLeast(0)

        MaterialAlertDialogBuilder(this)
            .setTitle("Pilih Asrama Penerima TOA")
            .setSingleChoiceItems(options.toTypedArray(), checkedIdx) { dialog, which ->
                val chosen = options[which]
                prefs.selectedAsrama = if (chosen == "Semua Asrama") "" else chosen
                updateAsramaCard()
                if (ToaForegroundService.isRunning && prefs.serviceEnabled) {
                    sendServiceAction(ToaForegroundService.ACTION_RECONNECT)
                }
                fetchTodayCalls()
                dialog.dismiss()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    private fun updateReadinessUi() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val ignoringBattery = pm.isIgnoringBatteryOptimizations(packageName)
        if (ignoringBattery) {
            binding.tvBatteryStatus.text = "Aman"
            binding.tvBatteryStatus.setBackgroundResource(R.drawable.bg_pill_emerald)
            binding.tvBatteryStatus.setTextColor(ContextCompat.getColor(this, R.color.status_emerald))
            binding.tvBatteryDesc.text = "Tidak dibatasi oleh penghemat baterai."
        } else {
            binding.tvBatteryStatus.text = "Atur"
            binding.tvBatteryStatus.setBackgroundResource(R.drawable.bg_pill_amber)
            binding.tvBatteryStatus.setTextColor(ContextCompat.getColor(this, R.color.status_amber))
            binding.tvBatteryDesc.text = "Ketuk agar aplikasi kebal penghemat baterai."
        }

        val notifGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        if (notifGranted) {
            binding.tvNotifStatus.text = "Aktif"
            binding.tvNotifStatus.setBackgroundResource(R.drawable.bg_pill_emerald)
            binding.tvNotifStatus.setTextColor(ContextCompat.getColor(this, R.color.status_emerald))
            binding.tvNotifDesc.text = "Notifikasi layanan siaga diizinkan."
        } else {
            binding.tvNotifStatus.text = "Izinkan"
            binding.tvNotifStatus.setBackgroundResource(R.drawable.bg_pill_amber)
            binding.tvNotifStatus.setTextColor(ContextCompat.getColor(this, R.color.status_amber))
            binding.tvNotifDesc.text = "Ketuk untuk mengizinkan notifikasi Android."
        }

        val exactAllowed = WatchdogReceiver.canUseExactAlarm(this)
        if (exactAllowed) {
            binding.tvExactAlarmStatus.text = "Aman"
            binding.tvExactAlarmStatus.setBackgroundResource(R.drawable.bg_pill_emerald)
            binding.tvExactAlarmStatus.setTextColor(ContextCompat.getColor(this, R.color.status_emerald))
            binding.tvExactAlarmDesc.text = "Wakeup AlarmClock diizinkan (anti-Doze aktif)."
        } else {
            binding.tvExactAlarmStatus.text = "Atur"
            binding.tvExactAlarmStatus.setBackgroundResource(R.drawable.bg_pill_amber)
            binding.tvExactAlarmStatus.setTextColor(ContextCompat.getColor(this, R.color.status_amber))
            binding.tvExactAlarmDesc.text = "Ketuk agar HP tetap bangun saat layar mati lama."
        }
    }

    private fun requestExactAlarmPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            Toast.makeText(this, "Perangkat ini otomatis mendukung alarm akurat.", Toast.LENGTH_SHORT).show()
            return
        }
        if (WatchdogReceiver.canUseExactAlarm(this)) {
            Toast.makeText(this, "Izin alarm akurat sudah aktif (aman).", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(this, "Buka Pengaturan → Aplikasi → PpMawar TOA → Alarm & Pengingat.", Toast.LENGTH_LONG).show()
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimization() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(packageName)) {
            Toast.makeText(this, "Optimasi baterai sudah dinonaktifkan (aman).", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {
                Toast.makeText(this, "Buka Pengaturan → Aplikasi → PpMawar TOA → Baterai.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun ensureNotificationPermissionPrompt(openSettingsIfDenied: Boolean = false) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        if (granted) return

        if (openSettingsIfDenied && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            requestNotifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            requestNotifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun showOemPersistenceTipsDialog() {
        val msg = """
            Agar TOA selalu aktif 24 jam penuh tanpa putus:

            1. Optimasi Baterai
            Pilih "Tidak Dibatasi / Unrestricted" di Pengaturan → Aplikasi → PpMawar TOA → Baterai.

            2. Kunci di Recent Apps (Gembok)
            Buka daftar aplikasi terbaru (Recent Apps), lalu tarik ke bawah / tahan ikon PpMawar TOA dan pilih "Kunci (Lock)".

            3. HP Xiaomi / Redmi / Poco (MIUI / HyperOS)
            Aktifkan "Mulai otomatis (Autostart)" dan pilih "Tidak ada pembatasan" pada Penghemat Baterai.

            4. HP Oppo / Realme / Vivo / Infinix
            Aktifkan "Auto-Start / Izinkan aktivitas latar belakang" di menu Baterai atau Manajemen Aplikasi.

            5. Catatan Penting Android
            Menutup dengan swipe dari Recent Apps AMAN (layanan tetap hidup & otomatis menyambung ulang). Namun tombol sistem "Paksa Berhenti (Force Stop)" di Pengaturan HP akan menghentikan semua aplikasi Android sampai dibuka ulang manual.

            6. Tips Perangkat
            Gunakan HP khusus ruang TOA agar suara notifikasi WhatsApp/telepon lain tidak ikut keluar ke corong speaker.
        """.trimIndent()

        MaterialAlertDialogBuilder(this)
            .setTitle("Panduan Anti-Mati 24 Jam")
            .setMessage(msg)
            .setPositiveButton("Mengerti", null)
            .setNeutralButton("Buka Info Aplikasi") { _, _ ->
                try {
                    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.parse("package:$packageName")
                    }
                    startActivity(intent)
                } catch (_: Exception) {
                }
            }
            .show()
    }

    private fun refreshServerData() {
        val token = prefs.authToken
        if (token.isBlank()) return

        lifecycleScope.launch {
            val res = withContext(Dispatchers.IO) {
                ToaApiClient.refreshProfile(prefs.serverUrl, token)
            }
            res.onSuccess { (user, asramas) ->
                prefs.user = user
                prefs.asramaList = asramas
                if (user.lockedAsrama.isNotBlank()) {
                    prefs.selectedAsrama = user.lockedAsrama
                }
                updateSubtitleViews(user)
                updateAsramaCard()
            }
            fetchTodayCalls()
        }
    }

    private fun fetchTodayCalls() {
        val token = prefs.authToken
        if (token.isBlank()) return
        lifecycleScope.launch {
            val res = withContext(Dispatchers.IO) {
                ToaApiClient.fetchTodayCalls(prefs.serverUrl, token, prefs.selectedAsrama, 30)
            }
            res.onSuccess { items ->
                ToaServiceState.replaceCallLogs(items)
            }
        }
    }

    private fun confirmLogout() {
        MaterialAlertDialogBuilder(this)
            .setTitle("Keluar dari PpMawar TOA?")
            .setMessage("Layanan Siaga TOA di perangkat ini akan dihentikan sampai Anda masuk kembali.")
            .setPositiveButton("Keluar") { _, _ ->
                sendServiceAction(ToaForegroundService.ACTION_STOP)
                prefs.clearSession()
                startActivity(Intent(this, LoginActivity::class.java))
                finish()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    private fun sendServiceAction(action: String) {
        val intent = Intent(this, ToaForegroundService::class.java).apply {
            this.action = action
        }
        try {
            ContextCompat.startForegroundService(this, intent)
        } catch (_: Exception) {
            Toast.makeText(this, "Tidak dapat menjalankan layanan TOA.", Toast.LENGTH_SHORT).show()
        }
    }
}
