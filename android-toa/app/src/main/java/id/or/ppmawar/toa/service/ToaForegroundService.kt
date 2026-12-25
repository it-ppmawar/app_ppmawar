package id.or.ppmawar.toa.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import id.or.ppmawar.toa.R
import id.or.ppmawar.toa.audio.BluetoothKeepAlive
import id.or.ppmawar.toa.audio.ChimePlayer
import id.or.ppmawar.toa.audio.ToaAudioPlayer
import id.or.ppmawar.toa.data.ApiHttpException
import id.or.ppmawar.toa.data.ConnectionStatus
import id.or.ppmawar.toa.data.PanggilanItem
import id.or.ppmawar.toa.data.ToaApiClient
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.receiver.WatchdogReceiver
import id.or.ppmawar.toa.ui.MainActivity
import okhttp3.Request
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class ToaForegroundService : Service() {

    private lateinit var prefs: ToaPrefs
    private lateinit var notificationManager: NotificationManager
    private lateinit var connectivityManager: ConnectivityManager
    private lateinit var powerManager: PowerManager
    private lateinit var audioPlayer: ToaAudioPlayer
    private val btKeepAlive = BluetoothKeepAlive()

    private var mediaSession: MediaSession? = null
    private var cpuWakeLock: PowerManager.WakeLock? = null
    private var playbackWakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    private val scheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private val audioExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val networkExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    private val sseGeneration = AtomicInteger(0)
    private val queueSize = AtomicInteger(0)
    private val totalPlayed = AtomicInteger(0)
    private val retryCount = AtomicInteger(0)
    private val lastSseActivityMs = AtomicLong(0L)
    private val queuedOrPlayingIds = ConcurrentHashMap.newKeySet<Int>()
    private val bellSyncInFlight = AtomicBoolean(false)

    private val explicitlyStopped = AtomicBoolean(false)
    private val networkCallbackRegistered = AtomicBoolean(false)
    private val powerReceiverRegistered = AtomicBoolean(false)
    private val pollInFlight = AtomicBoolean(false)

    @Volatile
    private var currentEventSource: EventSource? = null
    @Volatile
    private var reconnectFuture: ScheduledFuture<*>? = null
    @Volatile
    private var pollLoopFuture: ScheduledFuture<*>? = null

    private val powerStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent?) {
            if (explicitlyStopped.get() || !prefs.serviceEnabled || !prefs.isLoggedIn()) return
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    val isIdle = powerManager.isDeviceIdleMode
                    ToaServiceState.update { it.copy(screenOff = true, dozeActive = isIdle) }
                    ToaServiceState.appendLog("Layar mati — aktifkan AlarmClock anti-Doze")
                    acquireLocks()
                    ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                    syncKeepAliveState()
                    WatchdogReceiver.scheduleNextWakeup(
                        this@ToaForegroundService,
                        WatchdogReceiver.computeNextWakeDelayMs(prefs, true),
                        prefs.aggressiveDozeMode
                    )
                }

                Intent.ACTION_SCREEN_ON -> {
                    val isIdle = powerManager.isDeviceIdleMode
                    ToaServiceState.update { it.copy(screenOff = false, dozeActive = isIdle) }
                    ToaServiceState.appendLog("Layar menyala — cek panggilan tertunda")
                    acquireLocks()
                    syncKeepAliveState()
                    WatchdogReceiver.scheduleNextWakeup(
                        this@ToaForegroundService,
                        WatchdogReceiver.computeNextWakeDelayMs(prefs, false),
                        prefs.aggressiveDozeMode
                    )
                    networkExecutor.execute { pollAndMaintain("SCREEN_ON") }
                }

                PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED -> {
                    val isIdle = powerManager.isDeviceIdleMode
                    ToaServiceState.update { it.copy(dozeActive = isIdle) }
                    ToaServiceState.appendLog(if (isIdle) "Doze ON — menjaga wakeup & poll" else "Doze OFF — cek panggilan")
                    acquireLocks()
                    ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                    syncKeepAliveState()
                    WatchdogReceiver.schedulePeriodic(this@ToaForegroundService)
                    networkExecutor.execute { pollAndMaintain(if (isIdle) "DOZE_ON" else "DOZE_OFF") }
                }
            }
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            if (!explicitlyStopped.get() && prefs.serviceEnabled && prefs.isLoggedIn()) {
                retryCount.set(0)
                ToaServiceState.appendLog("Jaringan pulih — poll & sambung SSE")
                scheduleReconnect(500L)
                networkExecutor.execute {
                    pollAndMaintain("NET_UP")
                }
            }
        }

        override fun onLost(network: Network) {
            if (!explicitlyStopped.get() && prefs.serviceEnabled) {
                if (!hasActiveInternet()) {
                    ToaServiceState.appendLog("Koneksi internet terputus")
                    ToaServiceState.update {
                        it.copy(
                            connectionStatus = ConnectionStatus.OFFLINE,
                            lastError = "Koneksi internet terputus. Menunggu jaringan kembali..."
                        )
                    }
                    updateStandbyNotification()
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        prefs = ToaPrefs(this)
        notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
        audioPlayer = ToaAudioPlayer(this)
        createNotificationChannels()
        initMediaSession()
        isRunning = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_ENSURE_ALIVE

        // Selalu panggil startForeground segera untuk memenuhi batas waktu Android 8-15
        startForegroundCompat(buildStandbyNotification())

        when (action) {
            ACTION_STOP -> {
                ToaServiceState.appendLog("Siaga TOA dihentikan pengguna")
                stopServiceCleanly()
                return START_NOT_STICKY
            }

            ACTION_SKIP_CURRENT -> {
                audioPlayer.skipCurrent()
                if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                return START_STICKY
            }

            ACTION_TEST_AUDIO -> {
                if (!prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                enqueueTestAudio(stopAfterIfDisabled = !prefs.serviceEnabled)
                return if (prefs.serviceEnabled) START_STICKY else START_NOT_STICKY
            }

            ACTION_TRIGGER_LOCAL_BELL -> {
                if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                explicitlyStopped.set(false)
                acquireLocks()
                ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                syncKeepAliveState()
                registerNetworkCallbackIfNeeded()
                registerPowerReceiverIfNeeded()
                startPollLoop()
                WatchdogReceiver.schedulePeriodic(this)
                if (currentEventSource == null) {
                    retryCount.set(0)
                    connectSse()
                }
                val rutinKey = intent?.getStringExtra(BellAlarmScheduler.EXTRA_RUTIN_KEY).orEmpty()
                handleLocalBellTrigger(rutinKey)
                return START_STICKY
            }

            ACTION_SYNC_BELLS -> {
                if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                networkExecutor.execute { syncBellScheduleIfNeeded(force = true, reason = "MANUAL") }
                return START_STICKY
            }

            ACTION_WAKEUP_TICK -> {
                if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                explicitlyStopped.set(false)
                acquireLocks()
                ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                syncKeepAliveState()
                registerNetworkCallbackIfNeeded()
                registerPowerReceiverIfNeeded()
                startPollLoop()

                networkExecutor.execute {
                    pollAndMaintain("ALARM")
                    val staleSse = (System.currentTimeMillis() - lastSseActivityMs.get()) > 75_000L
                    if (currentEventSource == null || staleSse) {
                        ToaServiceState.appendLog("SSE senyap >75d — sambung ulang")
                        retryCount.set(0)
                        connectSse()
                    }
                }
                return START_STICKY
            }

            ACTION_RECONNECT -> {
                if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                ToaServiceState.appendLog("Perbarui koneksi & pengaturan")
                acquireLocks()
                ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                syncKeepAliveState()
                WatchdogReceiver.schedulePeriodic(this)
                retryCount.set(0)
                connectSse()
                networkExecutor.execute {
                    pollAndMaintain("RECONNECT")
                    syncBellScheduleIfNeeded(force = true, reason = "RECONNECT")
                }
                updateStandbyNotification()
                return START_STICKY
            }

            ACTION_START, ACTION_ENSURE_ALIVE -> {
                if (!prefs.isLoggedIn() || (action == ACTION_ENSURE_ALIVE && !prefs.serviceEnabled)) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }

                explicitlyStopped.set(false)
                prefs.serviceEnabled = true
                ToaServiceState.update {
                    it.copy(
                        serviceRunning = true,
                        screenOff = !powerManager.isInteractive,
                        dozeActive = powerManager.isDeviceIdleMode,
                        pendingAckCount = prefs.getPendingAcks().size
                    )
                }
                ToaServiceState.appendLog(
                    if (action == ACTION_START) "Siaga TOA diaktifkan" else "Service dipulihkan otomatis"
                )

                acquireLocks()
                ensureMediaSessionActive(null)
                registerNetworkCallbackIfNeeded()
                registerPowerReceiverIfNeeded()
                syncKeepAliveState()
                startPollLoop()
                WatchdogReceiver.schedulePeriodic(this)

                if (action == ACTION_START) {
                    audioExecutor.execute {
                        if (prefs.ringChime && prefs.volume > 0f) {
                            ChimePlayer.playSessionReadyChime(prefs.volume, prefs.useAlarmStream)
                        }
                    }
                }

                connectSse()
                BellAlarmScheduler.scheduleNext(this, prefs)
                networkExecutor.execute {
                    pollAndMaintain("START")
                    syncBellScheduleIfNeeded(force = true, reason = "START")
                }
                updateStandbyNotification()
                return START_STICKY
            }

            else -> {
                return if (prefs.serviceEnabled && prefs.isLoggedIn()) START_STICKY else {
                    stopServiceCleanly()
                    START_NOT_STICKY
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (prefs.serviceEnabled && !explicitlyStopped.get() && prefs.isLoggedIn()) {
            ToaServiceState.appendLog("Aplikasi di-swipe — jadwalkan restart")
            WatchdogReceiver.scheduleRestart(this, 1500L)
        }
    }

    override fun onDestroy() {
        isRunning = false
        val shouldRevive = prefs.serviceEnabled && !explicitlyStopped.get() && prefs.isLoggedIn()

        cancelSse()
        reconnectFuture?.cancel(true)
        pollLoopFuture?.cancel(true)
        unregisterNetworkCallbackIfNeeded()
        unregisterPowerReceiverIfNeeded()
        btKeepAlive.stop()
        releaseMediaSession()
        releaseLocks()
        audioPlayer.release()

        scheduler.shutdownNow()
        audioExecutor.shutdownNow()
        networkExecutor.shutdownNow()

        ToaServiceState.update {
            it.copy(
                serviceRunning = false,
                connectionStatus = ConnectionStatus.STOPPED,
                activeCall = null,
                queueSize = 0,
                btKeepAliveActive = false,
                mediaSessionActive = false
            )
        }

        if (shouldRevive) {
            WatchdogReceiver.scheduleRestart(applicationContext, 2000L)
        }
        super.onDestroy()
    }

    private fun stopServiceCleanly() {
        explicitlyStopped.set(true)
        prefs.serviceEnabled = false
        WatchdogReceiver.cancelPeriodic(this)
        BellAlarmScheduler.cancel(this)
        cancelSse()
        reconnectFuture?.cancel(true)
        pollLoopFuture?.cancel(true)
        unregisterNetworkCallbackIfNeeded()
        unregisterPowerReceiverIfNeeded()
        btKeepAlive.stop()
        releaseMediaSession()
        releaseLocks()
        notificationManager.cancel(NOTIF_ALERT_ID)
        ToaServiceState.update {
            it.copy(
                serviceRunning = false,
                connectionStatus = ConnectionStatus.STOPPED,
                activeCall = null,
                queueSize = 0,
                btKeepAliveActive = false,
                mediaSessionActive = false
            )
        }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun initMediaSession() {
        try {
            val session = MediaSession(this, "PpMawarToaSession")
            session.setCallback(object : MediaSession.Callback() {
                override fun onPlay() {
                    if (prefs.serviceEnabled && prefs.isLoggedIn()) {
                        syncKeepAliveState()
                        ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                    }
                }

                override fun onPause() {
                    // Jangan matikan siaga 24 jam secara tidak sengaja lewat tombol headset/layar kunci
                    if (prefs.serviceEnabled && prefs.isLoggedIn()) {
                        ensureMediaSessionActive(ToaServiceState.snapshot.value.activeCall)
                    }
                }
            })
            mediaSession = session
        } catch (_: Exception) {
            mediaSession = null
        }
    }

    private fun ensureMediaSessionActive(activeCall: PanggilanItem?) {
        val session = mediaSession ?: return
        try {
            val asramaLabel = prefs.selectedAsrama.ifBlank { "Semua Asrama" }
            val meta = MediaMetadata.Builder()
                .putString(
                    MediaMetadata.METADATA_KEY_TITLE,
                    if (activeCall != null) "Menyiarkan: ${activeCall.santriNama}" else "Siaga Latar Belakang TOA"
                )
                .putString(MediaMetadata.METADATA_KEY_ARTIST, "PpMawar TOA · $asramaLabel")
                .build()
            session.setMetadata(meta)

            val state = PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PLAY_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1.0f)
                .build()
            session.setPlaybackState(state)
            session.isActive = true
            ToaServiceState.update { it.copy(mediaSessionActive = true) }
        } catch (_: Exception) {
            ToaServiceState.update { it.copy(mediaSessionActive = false) }
        }
    }

    private fun releaseMediaSession() {
        val session = mediaSession ?: return
        mediaSession = null
        try {
            val state = PlaybackState.Builder()
                .setState(PlaybackState.STATE_STOPPED, 0L, 0f)
                .build()
            session.setPlaybackState(state)
            session.isActive = false
            session.release()
        } catch (_: Exception) {
        }
    }

    private fun syncKeepAliveState() {
        val active = if (prefs.btKeepAlive) btKeepAlive.start() else {
            btKeepAlive.stop()
            false
        }
        ToaServiceState.update { it.copy(btKeepAliveActive = active) }
    }

    private fun startPollLoop() {
        if (pollLoopFuture != null && pollLoopFuture?.isCancelled == false) return
        pollLoopFuture = scheduler.scheduleAtFixedRate({
            if (!explicitlyStopped.get() && prefs.serviceEnabled && prefs.isLoggedIn()) {
                pollAndMaintain("TIMER")
            }
        }, 12L, 15L, TimeUnit.SECONDS)
    }

    /**
     * Poll atomik HTTPS + heartbeat + flush ACK selesai.
     * Menjamin panggilan tetap masuk maksimal ~15-60 detik bahkan saat SSE dibekukan Doze/4G.
     */
    private fun pollAndMaintain(source: String) {
        if (!pollInFlight.compareAndSet(false, true)) return
        try {
            val serverUrl = prefs.serverUrl
            val asrama = prefs.selectedAsrama
            val token = prefs.authToken
            val deviceId = prefs.deviceId

            if (token.isNotBlank()) {
                ToaApiClient.pollPendingCalls(serverUrl, token, deviceId, asrama)
                    .onSuccess { pollResult ->
                        val items = pollResult.items
                        val nowStr = SimpleDateFormat("HH:mm:ss", Locale("id", "ID")).format(Date())
                        val statusNow = ToaServiceState.snapshot.value.connectionStatus
                        ToaServiceState.update {
                            it.copy(
                                lastPollTime = nowStr,
                                lastHeartbeatTime = nowStr,
                                screenOff = !powerManager.isInteractive,
                                dozeActive = powerManager.isDeviceIdleMode,
                                connectionStatus = if (statusNow == ConnectionStatus.OFFLINE || statusNow == ConnectionStatus.AUTH_ERROR) {
                                    ConnectionStatus.ONLINE
                                } else {
                                    statusNow
                                }
                            )
                        }
                        if (items.isNotEmpty()) {
                            ToaServiceState.appendLog("Poll[$source] klaim ${items.size} panggilan")
                            items.forEach { enqueueIncomingCall(it, "POLL:$source") }
                        } else if (source == "ALARM" || source == "SCREEN_ON" || source == "DOZE_ON") {
                            ToaServiceState.appendLog("Poll[$source] OK (0 antrean)")
                        }
                        val remoteVersion = pollResult.bellScheduleVersion
                        val versionChanged = remoteVersion.isNotBlank() && remoteVersion != prefs.bellScheduleVersion
                        val staleSync = (System.currentTimeMillis() - prefs.lastBellSyncMs) > 10 * 60_000L
                        if (versionChanged || staleSync) {
                            syncBellScheduleIfNeeded(force = versionChanged, reason = if (versionChanged) "VER_CHANGE" else "PERIODIC")
                        }
                    }
                    .onFailure { err ->
                        if (err is ApiHttpException && err.code == 401) {
                            ToaServiceState.appendLog("Poll[$source] gagal HTTP 401 (login ulang)")
                            ToaServiceState.update {
                                it.copy(
                                    connectionStatus = ConnectionStatus.AUTH_ERROR,
                                    lastError = "Sesi login berakhir. Silakan keluar lalu masuk kembali."
                                )
                            }
                            updateStandbyNotification()
                        } else if (err is ApiHttpException && err.code == 404) {
                            // Fallback ke heartbeat lama jika endpoint baru belum tersedia di server
                            ToaApiClient.sendHeartbeat(serverUrl, deviceId, asrama)
                                .onSuccess { pendingCount ->
                                    val nowStr = SimpleDateFormat("HH:mm:ss", Locale("id", "ID")).format(Date())
                                    ToaServiceState.update { it.copy(lastHeartbeatTime = nowStr) }
                                    if (pendingCount > 0) {
                                        connectSse()
                                    }
                                }
                        } else if (source == "ALARM" || source == "SCREEN_ON") {
                            ToaServiceState.appendLog("Poll[$source] gagal: ${err.message?.take(40) ?: "error"}")
                        }
                    }

                // Kirim ulang status 'selesai' untuk panggilan yang belum sempat terkonfirmasi
                val pendingAcks = prefs.getPendingAcks()
                for (callId in pendingAcks) {
                    val result = ToaApiClient.markCallStatus(serverUrl, token, callId, "selesai")
                    result.onSuccess {
                        prefs.removePendingAck(callId)
                    }.onFailure { err ->
                        if (err is ApiHttpException && err.code == 404) {
                            prefs.removePendingAck(callId)
                        }
                    }
                }
                ToaServiceState.update { it.copy(pendingAckCount = prefs.getPendingAcks().size) }
            }
        } finally {
            pollInFlight.set(false)
        }
    }

    private fun connectSse() {
        if (explicitlyStopped.get() || !prefs.serviceEnabled || !prefs.isLoggedIn()) return

        reconnectFuture?.cancel(false)
        cancelSse()

        val gen = sseGeneration.incrementAndGet()
        val url = ToaApiClient.buildSseUrl(
            serverUrl = prefs.serverUrl,
            asrama = prefs.selectedAsrama,
            deviceId = prefs.deviceId
        )

        ToaServiceState.update {
            it.copy(
                connectionStatus = if (retryCount.get() == 0) {
                    ConnectionStatus.CONNECTING
                } else {
                    ConnectionStatus.RECONNECTING
                }
            )
        }
        updateStandbyNotification()

        val request = Request.Builder()
            .url(url)
            .header("Accept", "text/event-stream")
            .header("Cache-Control", "no-cache")
            .build()

        val factory = EventSources.createFactory(ToaApiClient.sseClient)
        currentEventSource = factory.newEventSource(request, object : EventSourceListener() {
            override fun onOpen(eventSource: EventSource, response: Response) {
                if (gen != sseGeneration.get()) return
                lastSseActivityMs.set(System.currentTimeMillis())
                retryCount.set(0)
                ToaServiceState.appendLog("SSE terhubung")
                ToaServiceState.update {
                    it.copy(
                        connectionStatus = ConnectionStatus.ONLINE,
                        lastError = ""
                    )
                }
                updateStandbyNotification()
            }

            override fun onEvent(
                eventSource: EventSource,
                id: String?,
                type: String?,
                data: String
            ) {
                if (gen != sseGeneration.get()) return
                lastSseActivityMs.set(System.currentTimeMillis())
                when (type) {
                    "connected" -> {
                        retryCount.set(0)
                        ToaServiceState.update {
                            it.copy(connectionStatus = ConnectionStatus.ONLINE, lastError = "")
                        }
                        updateStandbyNotification()
                    }

                    "panggilan" -> {
                        handleIncomingCallJson(data)
                    }
                }
            }

            override fun onClosed(eventSource: EventSource) {
                if (gen != sseGeneration.get()) return
                if (!explicitlyStopped.get() && prefs.serviceEnabled) {
                    ToaServiceState.appendLog("SSE ditutup server — sambung ulang")
                    scheduleReconnect(2000L)
                }
            }

            override fun onFailure(
                eventSource: EventSource,
                t: Throwable?,
                response: Response?
            ) {
                if (gen != sseGeneration.get()) return
                if (explicitlyStopped.get() || !prefs.serviceEnabled) return

                val msg = when {
                    response != null -> "Server merespons HTTP ${response.code}"
                    !hasActiveInternet() -> "Tidak ada koneksi internet"
                    !t?.message.isNullOrBlank() -> "Koneksi terputus: ${t?.message}"
                    else -> "Koneksi terputus, menyambung ulang..."
                }
                ToaServiceState.appendLog("SSE putus: ${msg.take(45)}")
                ToaServiceState.update {
                    it.copy(
                        connectionStatus = if (hasActiveInternet()) {
                            ConnectionStatus.RECONNECTING
                        } else {
                            ConnectionStatus.OFFLINE
                        },
                        lastError = msg
                    )
                }
                updateStandbyNotification()
                scheduleReconnectWithBackoff()
            }
        })
    }

    private fun cancelSse() {
        sseGeneration.incrementAndGet()
        val old = currentEventSource
        currentEventSource = null
        try {
            old?.cancel()
        } catch (_: Exception) {
        }
    }

    private fun scheduleReconnectWithBackoff() {
        val attempt = retryCount.incrementAndGet().coerceAtMost(6)
        val delayMs = when (attempt) {
            1 -> 1500L
            2 -> 3000L
            3 -> 6000L
            4 -> 12000L
            5 -> 20000L
            else -> 30000L
        }
        scheduleReconnect(delayMs)
    }

    private fun scheduleReconnect(delayMs: Long) {
        reconnectFuture?.cancel(false)
        if (explicitlyStopped.get() || !prefs.serviceEnabled || !prefs.isLoggedIn()) return
        reconnectFuture = scheduler.schedule({
            connectSse()
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun handleIncomingCallJson(rawJson: String) {
        val item = try {
            ToaApiClient.parsePanggilan(JSONObject(rawJson))
        } catch (_: Exception) {
            return
        }
        enqueueIncomingCall(item, "SSE")
    }

    private fun syncBellScheduleIfNeeded(force: Boolean, reason: String) {
        val token = prefs.authToken
        if (token.isBlank()) return
        if (!force && (System.currentTimeMillis() - prefs.lastBellSyncMs) < 5 * 60_000L) return
        if (!bellSyncInFlight.compareAndSet(false, true)) return
        try {
            ToaApiClient.fetchBellSchedule(prefs.serverUrl, token, prefs.selectedAsrama)
                .onSuccess { resp ->
                    BellAlarmScheduler.saveSchedules(prefs, resp.items, resp.scheduleVersion)
                    BellAlarmScheduler.scheduleNext(this, prefs)
                    val nowStr = SimpleDateFormat("HH:mm:ss", Locale("id", "ID")).format(Date())
                    ToaServiceState.update { it.copy(lastBellSyncTime = nowStr) }
                    ToaServiceState.appendLog("SyncBell[$reason]: ${resp.items.size} jadwal (v${resp.scheduleVersion.takeLast(5)})")
                }
                .onFailure { err ->
                    BellAlarmScheduler.scheduleNext(this, prefs)
                    if (force) {
                        ToaServiceState.appendLog("SyncBell[$reason] gagal: ${err.message?.take(35) ?: "error"}")
                    }
                }
        } finally {
            bellSyncInFlight.set(false)
        }
    }

    private fun handleLocalBellTrigger(rutinKey: String) {
        val bellItem = BellAlarmScheduler.findByKey(prefs, rutinKey)
        if (bellItem == null) {
            BellAlarmScheduler.scheduleNext(this, prefs)
            return
        }
        if (prefs.hasProcessedRutinKey(bellItem.rutinKey)) {
            ToaServiceState.appendLog("Bell lokal dilewati (sudah diputar): ${bellItem.jam}")
            BellAlarmScheduler.scheduleNext(this, prefs)
            return
        }

        prefs.markProcessedRutinKey(bellItem.rutinKey)
        BellAlarmScheduler.scheduleNext(this, prefs)

        val localPanggilan = PanggilanItem(
            id = -2,
            santriNama = bellItem.label,
            namaAsrama = prefs.selectedAsrama.ifBlank { "Semua Asrama" },
            teksPanggilan = bellItem.teksPanggilan,
            tujuan = "Bell ${bellItem.jam} WIB",
            pengulangan = bellItem.pengulangan,
            bahasa = bellItem.bahasa,
            segmenTts = bellItem.segmenTts,
            jenisSuara = bellItem.jenisSuara,
            status = "dibacakan",
            jamPanggilan = bellItem.jam,
            namaPemanggil = if (bellItem.sumber == "auto") "Sinkron Jadwal" else "Bell Lokal Tepat Waktu",
            tipePanggilan = if (bellItem.sumber == "auto") "bell_auto" else "bell_rutin",
            nadaBel = bellItem.nadaBel,
            modeSuara = bellItem.modeSuara,
            volume = bellItem.volume,
            rate = bellItem.rate,
            rutinKey = bellItem.rutinKey
        )

        enqueueIncomingCall(localPanggilan, "LOCAL_ALARM")
    }

    private fun enqueueIncomingCall(item: PanggilanItem, source: String) {
        val isBell = item.tipePanggilan.startsWith("bell") || item.modeSuara == "bell_only"
        val hasPlayableAudio = if (item.modeSuara == "bell_only") true else (item.teksPanggilan.isNotBlank() || item.segmenTts.isNotEmpty() || (isBell && item.nadaBel != "tanpa_bel"))
        if (!hasPlayableAudio) return

        // Anti-duplikat antara Alarm lokal :00 dan event server SSE/poll (pakai rutinKey yang identik)
        if (source != "LOCAL_ALARM" && item.rutinKey.isNotBlank() && prefs.hasProcessedRutinKey(item.rutinKey)) {
            ToaServiceState.appendLog("Skip duplikat bell #${item.id} (${item.rutinKey.take(18)})")
            if (item.id > 0) {
                networkExecutor.execute { ackCallCompleted(item.id) }
            }
            return
        }

        if (item.id > 0 && (prefs.hasProcessedId(item.id) || queuedOrPlayingIds.contains(item.id))) {
            networkExecutor.execute { ackCallCompleted(item.id) }
            return
        }

        if (item.id > 0) {
            queuedOrPlayingIds.add(item.id)
            prefs.markProcessedId(item.id)
        }
        if (item.rutinKey.isNotBlank()) {
            prefs.markProcessedRutinKey(item.rutinKey)
        }

        val enriched = if (item.jamPanggilan.isBlank()) {
            val now = SimpleDateFormat("HH:mm", Locale("id", "ID")).format(Date())
            item.copy(jamPanggilan = now)
        } else {
            item
        }

        val newQueue = queueSize.incrementAndGet()
        ToaServiceState.update { it.copy(queueSize = newQueue) }
        ToaServiceState.appendLog("Terima #${enriched.id} via $source")

        audioExecutor.execute {
            acquirePlaybackWakeLock(120_000L)
            try {
                ToaServiceState.update { it.copy(activeCall = enriched) }
                ensureMediaSessionActive(enriched)
                updateStandbyNotification()
                postIncomingCallAlertNotification(enriched)

                audioPlayer.playPanggilan(enriched, prefs)

                val doneItem = enriched.copy(status = "selesai")
                ToaServiceState.pushCallLog(doneItem)
                val count = totalPlayed.incrementAndGet()
                ToaServiceState.update { it.copy(totalPlayedSession = count) }
                ToaServiceState.appendLog("Selesai putar #${enriched.id}")
                if (enriched.id > 0) {
                    ackCallCompleted(enriched.id)
                }
            } finally {
                if (enriched.id > 0) {
                    queuedOrPlayingIds.remove(enriched.id)
                }
                val left = queueSize.decrementAndGet().coerceAtLeast(0)
                ToaServiceState.update {
                    it.copy(
                        activeCall = null,
                        queueSize = left
                    )
                }
                ensureMediaSessionActive(null)
                notificationManager.cancel(NOTIF_ALERT_ID)
                updateStandbyNotification()
                releasePlaybackWakeLock()
                try {
                    Thread.sleep(1000L)
                } catch (_: InterruptedException) {
                }
            }
        }
    }

    private fun enqueueTestAudio(stopAfterIfDisabled: Boolean) {
        val asramaLabel = prefs.selectedAsrama.ifBlank { "Semua Asrama" }
        val testItem = PanggilanItem(
            id = -1,
            santriNama = "Tes Audio TOA",
            namaAsrama = asramaLabel,
            teksPanggilan = "Assalamualaikum warahmatullahi wabarakatuh. Tes suara sistem TOA Pondok Pesantren Matholi'ul Anwar untuk $asramaLabel berhasil terhubung.",
            tujuan = "Uji Coba Perangkat",
            pengulangan = 1,
            bahasa = "id",
            jenisSuara = if (prefs.voiceOverride == "wanita") "wanita" else "pria",
            status = "selesai",
            jamPanggilan = SimpleDateFormat("HH:mm", Locale("id", "ID")).format(Date()),
            namaPemanggil = "Sistem"
        )

        audioExecutor.execute {
            acquirePlaybackWakeLock(60_000L)
            ToaServiceState.update { it.copy(activeCall = testItem) }
            ensureMediaSessionActive(testItem)
            updateStandbyNotification()
            try {
                audioPlayer.playPanggilan(testItem, prefs)
                ToaServiceState.appendLog("Tes audio selesai")
            } finally {
                ToaServiceState.update { it.copy(activeCall = null) }
                releasePlaybackWakeLock()
                if (stopAfterIfDisabled && !prefs.serviceEnabled) {
                    ServiceCompat.stopForeground(this@ToaForegroundService, ServiceCompat.STOP_FOREGROUND_REMOVE)
                    stopSelf()
                } else {
                    ensureMediaSessionActive(null)
                    updateStandbyNotification()
                }
            }
        }
    }

    private fun ackCallCompleted(callId: Int) {
        val token = prefs.authToken
        if (token.isBlank()) {
            prefs.addPendingAck(callId)
            ToaServiceState.update { it.copy(pendingAckCount = prefs.getPendingAcks().size) }
            return
        }
        val res = ToaApiClient.markCallStatus(prefs.serverUrl, token, callId, "selesai")
        res.onSuccess {
            prefs.removePendingAck(callId)
            ToaServiceState.appendLog("ACK selesai #$callId OK")
        }.onFailure { err ->
            if (err is ApiHttpException && err.code == 404) {
                prefs.removePendingAck(callId)
            } else {
                prefs.addPendingAck(callId)
                ToaServiceState.appendLog("ACK #$callId tertunda (retry)")
            }
        }
        ToaServiceState.update { it.copy(pendingAckCount = prefs.getPendingAcks().size) }
    }

    private fun acquireLocks() {
        try {
            if (cpuWakeLock == null) {
                cpuWakeLock = powerManager.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "ppmawar:ToaCpuWakeLock"
                ).apply {
                    setReferenceCounted(false)
                }
            }
            if (cpuWakeLock?.isHeld == false) {
                cpuWakeLock?.acquire()
            }
        } catch (_: Exception) {
        }

        try {
            if (wifiLock == null) {
                val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                } else {
                    @Suppress("DEPRECATION")
                    WifiManager.WIFI_MODE_FULL_HIGH_PERF
                }
                wifiLock = wm.createWifiLock(mode, "ppmawar:ToaWifiLock").apply {
                    setReferenceCounted(false)
                }
            }
            if (wifiLock?.isHeld == false) {
                wifiLock?.acquire()
            }
        } catch (_: Exception) {
        }
    }

    private fun acquirePlaybackWakeLock(timeoutMs: Long) {
        try {
            if (playbackWakeLock == null) {
                playbackWakeLock = powerManager.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "ppmawar:ToaPlaybackWakeLock"
                ).apply {
                    setReferenceCounted(false)
                }
            }
            playbackWakeLock?.acquire(timeoutMs)
        } catch (_: Exception) {
        }
    }

    private fun releasePlaybackWakeLock() {
        try {
            if (playbackWakeLock?.isHeld == true) playbackWakeLock?.release()
        } catch (_: Exception) {
        }
    }

    private fun releaseLocks() {
        releasePlaybackWakeLock()
        try {
            if (cpuWakeLock?.isHeld == true) cpuWakeLock?.release()
        } catch (_: Exception) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {
        }
    }

    private fun registerPowerReceiverIfNeeded() {
        if (powerReceiverRegistered.get()) return
        try {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(powerStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(powerStateReceiver, filter)
            }
            powerReceiverRegistered.set(true)
        } catch (_: Exception) {
        }
    }

    private fun unregisterPowerReceiverIfNeeded() {
        if (!powerReceiverRegistered.compareAndSet(true, false)) return
        try {
            unregisterReceiver(powerStateReceiver)
        } catch (_: Exception) {
        }
    }

    private fun registerNetworkCallbackIfNeeded() {
        if (networkCallbackRegistered.get()) return
        try {
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            connectivityManager.registerNetworkCallback(req, networkCallback)
            networkCallbackRegistered.set(true)
        } catch (_: Exception) {
        }
    }

    private fun unregisterNetworkCallbackIfNeeded() {
        if (!networkCallbackRegistered.compareAndSet(true, false)) return
        try {
            connectivityManager.unregisterNetworkCallback(networkCallback)
        } catch (_: Exception) {
        }
    }

    private fun hasActiveInternet(): Boolean {
        return try {
            val network = connectivityManager.activeNetwork ?: return false
            val caps = connectivityManager.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Exception) {
            false
        }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val standbyChannel = NotificationChannel(
            CHANNEL_STANDBY_ID,
            getString(R.string.notif_channel_standby_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.notif_channel_standby_desc)
            setShowBadge(false)
            setSound(null, null)
            enableVibration(false)
        }

        val alertChannel = NotificationChannel(
            CHANNEL_ALERT_ID,
            getString(R.string.notif_channel_alert_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = getString(R.string.notif_channel_alert_desc)
            setSound(null, null)
            enableVibration(true)
        }

        notificationManager.createNotificationChannel(standbyChannel)
        notificationManager.createNotificationChannel(alertChannel)
    }

    private fun buildStandbyNotification(): Notification {
        val snap = ToaServiceState.snapshot.value
        val asramaLabel = prefs.selectedAsrama.ifBlank { "Semua Asrama" }

        val title = when {
            snap.activeCall != null -> "Menyiarkan: ${snap.activeCall.santriNama}"
            snap.connectionStatus == ConnectionStatus.ONLINE -> "TOA Siaga Online"
            snap.connectionStatus == ConnectionStatus.CONNECTING -> "Menghubungkan ke TOA..."
            snap.connectionStatus == ConnectionStatus.RECONNECTING -> "Menyambung ulang TOA..."
            snap.connectionStatus == ConnectionStatus.OFFLINE -> "TOA Menunggu Internet"
            snap.connectionStatus == ConnectionStatus.AUTH_ERROR -> "TOA Perlu Login Ulang"
            else -> "PpMawar TOA Siaga"
        }

        val subtitle = when {
            snap.activeCall != null -> {
                listOf(snap.activeCall.namaKamar, snap.activeCall.tujuan)
                    .filter { it.isNotBlank() }
                    .joinToString(" · ")
                    .ifBlank { asramaLabel }
            }
            snap.queueSize > 0 -> "$asramaLabel · ${snap.queueSize} antrean"
            else -> "$asramaLabel · Siap menerima panggilan"
        }

        val openPi = PendingIntent.getActivity(
            this,
            1001,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopPi = PendingIntent.getService(
            this,
            1002,
            Intent(this, ToaForegroundService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, CHANNEL_STANDBY_ID)
            .setSmallIcon(R.drawable.ic_notif_toa)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openPi)

        if (snap.activeCall != null) {
            val skipPi = PendingIntent.getService(
                this,
                1003,
                Intent(this, ToaForegroundService::class.java).apply { action = ACTION_SKIP_CURRENT },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, getString(R.string.action_skip), skipPi)
        } else {
            val testPi = PendingIntent.getService(
                this,
                1004,
                Intent(this, ToaForegroundService::class.java).apply { action = ACTION_TEST_AUDIO },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, getString(R.string.action_test), testPi)
        }

        builder.addAction(0, getString(R.string.action_stop), stopPi)
        return builder.build()
    }

    private fun postIncomingCallAlertNotification(item: PanggilanItem) {
        val openPi = PendingIntent.getActivity(
            this,
            1010,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val details = listOf(item.namaKamar, item.namaAsrama, item.tujuan.takeIf { it.isNotBlank() }?.let { "Menuju $it" })
            .filterNotNull()
            .filter { it.isNotBlank() }
            .joinToString(" · ")

        val notif = NotificationCompat.Builder(this, CHANNEL_ALERT_ID)
            .setSmallIcon(R.drawable.ic_notif_toa)
            .setContentTitle("Panggilan: ${item.santriNama}")
            .setContentText(details.ifBlank { item.teksPanggilan.take(100) })
            .setStyle(NotificationCompat.BigTextStyle().bigText(item.teksPanggilan))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openPi)
            .build()
        try {
            notificationManager.notify(NOTIF_ALERT_ID, notif)
        } catch (_: SecurityException) {
        }
    }

    private fun updateStandbyNotification() {
        try {
            notificationManager.notify(NOTIF_STANDBY_ID, buildStandbyNotification())
        } catch (_: Exception) {
        }
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIF_STANDBY_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIF_STANDBY_ID, notification)
        }
    }

    companion object {
        const val CHANNEL_STANDBY_ID = "toa_standby_channel"
        const val CHANNEL_ALERT_ID = "toa_alert_channel"
        private const val NOTIF_STANDBY_ID = 9101
        private const val NOTIF_ALERT_ID = 9102

        const val ACTION_START = "id.or.ppmawar.toa.ACTION_START"
        const val ACTION_STOP = "id.or.ppmawar.toa.ACTION_STOP"
        const val ACTION_RECONNECT = "id.or.ppmawar.toa.ACTION_RECONNECT"
        const val ACTION_TEST_AUDIO = "id.or.ppmawar.toa.ACTION_TEST_AUDIO"
        const val ACTION_SKIP_CURRENT = "id.or.ppmawar.toa.ACTION_SKIP_CURRENT"
        const val ACTION_ENSURE_ALIVE = "id.or.ppmawar.toa.ACTION_ENSURE_ALIVE"
        const val ACTION_WAKEUP_TICK = "id.or.ppmawar.toa.ACTION_WAKEUP_TICK"
        const val ACTION_TRIGGER_LOCAL_BELL = "id.or.ppmawar.toa.ACTION_TRIGGER_LOCAL_BELL"
        const val ACTION_SYNC_BELLS = "id.or.ppmawar.toa.ACTION_SYNC_BELLS"

        @Volatile
        var isRunning: Boolean = false
            private set
    }
}
