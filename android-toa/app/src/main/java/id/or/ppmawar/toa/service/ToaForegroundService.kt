package id.or.ppmawar.toa.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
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

class ToaForegroundService : Service() {

    private lateinit var prefs: ToaPrefs
    private lateinit var notificationManager: NotificationManager
    private lateinit var connectivityManager: ConnectivityManager
    private lateinit var audioPlayer: ToaAudioPlayer
    private val btKeepAlive = BluetoothKeepAlive()

    private var cpuWakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    private val scheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private val audioExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private val networkExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    private val sseGeneration = AtomicInteger(0)
    private val queueSize = AtomicInteger(0)
    private val totalPlayed = AtomicInteger(0)
    private val retryCount = AtomicInteger(0)
    private val queuedOrPlayingIds = ConcurrentHashMap.newKeySet<Int>()

    private val explicitlyStopped = AtomicBoolean(false)
    private val networkCallbackRegistered = AtomicBoolean(false)

    @Volatile
    private var currentEventSource: EventSource? = null
    @Volatile
    private var reconnectFuture: ScheduledFuture<*>? = null
    @Volatile
    private var heartbeatFuture: ScheduledFuture<*>? = null

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            if (!explicitlyStopped.get() && prefs.serviceEnabled && prefs.isLoggedIn()) {
                retryCount.set(0)
                scheduleReconnect(500L)
                networkExecutor.execute {
                    sendHeartbeatAndFlushAcks()
                }
            }
        }

        override fun onLost(network: Network) {
            if (!explicitlyStopped.get() && prefs.serviceEnabled) {
                if (!hasActiveInternet()) {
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
        audioPlayer = ToaAudioPlayer(this)
        createNotificationChannels()
        isRunning = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_ENSURE_ALIVE

        // Selalu panggil startForeground segera untuk memenuhi batas waktu Android 8-15
        startForegroundCompat(buildStandbyNotification())

        when (action) {
            ACTION_STOP -> {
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

            ACTION_RECONNECT -> {
                if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
                    stopServiceCleanly()
                    return START_NOT_STICKY
                }
                syncKeepAliveState()
                retryCount.set(0)
                connectSse()
                networkExecutor.execute { sendHeartbeatAndFlushAcks() }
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
                        pendingAckCount = prefs.getPendingAcks().size
                    )
                }

                acquireLocks()
                registerNetworkCallbackIfNeeded()
                syncKeepAliveState()
                startHeartbeatLoop()
                WatchdogReceiver.schedulePeriodic(this)

                if (action == ACTION_START) {
                    audioExecutor.execute {
                        if (prefs.ringChime && prefs.volume > 0f) {
                            ChimePlayer.playSessionReadyChime(prefs.volume, prefs.useAlarmStream)
                        }
                    }
                }

                connectSse()
                networkExecutor.execute { sendHeartbeatAndFlushAcks() }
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
            WatchdogReceiver.scheduleRestart(this, 1500L)
        }
    }

    override fun onDestroy() {
        isRunning = false
        val shouldRevive = prefs.serviceEnabled && !explicitlyStopped.get() && prefs.isLoggedIn()

        cancelSse()
        reconnectFuture?.cancel(true)
        heartbeatFuture?.cancel(true)
        unregisterNetworkCallbackIfNeeded()
        btKeepAlive.stop()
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
                btKeepAliveActive = false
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
        cancelSse()
        reconnectFuture?.cancel(true)
        heartbeatFuture?.cancel(true)
        unregisterNetworkCallbackIfNeeded()
        btKeepAlive.stop()
        releaseLocks()
        notificationManager.cancel(NOTIF_ALERT_ID)
        ToaServiceState.update {
            it.copy(
                serviceRunning = false,
                connectionStatus = ConnectionStatus.STOPPED,
                activeCall = null,
                queueSize = 0,
                btKeepAliveActive = false
            )
        }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun syncKeepAliveState() {
        val active = if (prefs.btKeepAlive) btKeepAlive.start() else {
            btKeepAlive.stop()
            false
        }
        ToaServiceState.update { it.copy(btKeepAliveActive = active) }
    }

    private fun startHeartbeatLoop() {
        if (heartbeatFuture != null && heartbeatFuture?.isCancelled == false) return
        heartbeatFuture = scheduler.scheduleAtFixedRate({
            if (!explicitlyStopped.get() && prefs.serviceEnabled && prefs.isLoggedIn()) {
                sendHeartbeatAndFlushAcks()
            }
        }, 5L, 30L, TimeUnit.SECONDS)
    }

    private fun sendHeartbeatAndFlushAcks() {
        val serverUrl = prefs.serverUrl
        val asrama = prefs.selectedAsrama
        val token = prefs.authToken

        ToaApiClient.sendHeartbeat(serverUrl, prefs.deviceId, asrama)
            .onSuccess {
                val timeStr = SimpleDateFormat("HH:mm:ss", Locale("id", "ID")).format(Date())
                ToaServiceState.update { it.copy(lastHeartbeatTime = timeStr) }
            }

        // Kirim ulang status 'selesai' untuk panggilan yang belum sempat terkonfirmasi
        if (token.isNotBlank()) {
            val pendingAcks = prefs.getPendingAcks()
            for (callId in pendingAcks) {
                val result = ToaApiClient.markCallStatus(serverUrl, token, callId, "selesai")
                result.onSuccess {
                    prefs.removePendingAck(callId)
                }.onFailure { err ->
                    if (err is ApiHttpException && err.code == 404) {
                        prefs.removePendingAck(callId)
                    } else if (err is ApiHttpException && err.code == 401) {
                        ToaServiceState.update {
                            it.copy(
                                connectionStatus = ConnectionStatus.AUTH_ERROR,
                                lastError = "Sesi login berakhir. Silakan keluar lalu masuk kembali."
                            )
                        }
                        updateStandbyNotification()
                    }
                }
            }
            ToaServiceState.update { it.copy(pendingAckCount = prefs.getPendingAcks().size) }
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
                retryCount.set(0)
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
        if (item.teksPanggilan.isBlank()) return

        if (item.id > 0 && (prefs.hasProcessedId(item.id) || queuedOrPlayingIds.contains(item.id))) {
            // Pastikan server tetap menerima ack selesai jika sebelumnya sempat gagal
            if (item.id > 0) {
                networkExecutor.execute { ackCallCompleted(item.id) }
            }
            return
        }

        if (item.id > 0) {
            queuedOrPlayingIds.add(item.id)
            prefs.markProcessedId(item.id)
        }

        val enriched = if (item.jamPanggilan.isBlank()) {
            val now = SimpleDateFormat("HH:mm", Locale("id", "ID")).format(Date())
            item.copy(jamPanggilan = now)
        } else {
            item
        }

        val newQueue = queueSize.incrementAndGet()
        ToaServiceState.update { it.copy(queueSize = newQueue) }

        audioExecutor.execute {
            try {
                ToaServiceState.update { it.copy(activeCall = enriched) }
                updateStandbyNotification()
                postIncomingCallAlertNotification(enriched)

                audioPlayer.playPanggilan(enriched, prefs)

                val doneItem = enriched.copy(status = "selesai")
                ToaServiceState.pushCallLog(doneItem)
                val count = totalPlayed.incrementAndGet()
                ToaServiceState.update { it.copy(totalPlayedSession = count) }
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
                notificationManager.cancel(NOTIF_ALERT_ID)
                updateStandbyNotification()
                // Jeda singkat antar panggilan berurutan agar jelas terdengar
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
            ToaServiceState.update { it.copy(activeCall = testItem) }
            updateStandbyNotification()
            try {
                audioPlayer.playPanggilan(testItem, prefs)
            } finally {
                ToaServiceState.update { it.copy(activeCall = null) }
                if (stopAfterIfDisabled && !prefs.serviceEnabled) {
                    ServiceCompat.stopForeground(this@ToaForegroundService, ServiceCompat.STOP_FOREGROUND_REMOVE)
                    stopSelf()
                } else {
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
        }.onFailure { err ->
            if (err is ApiHttpException && err.code == 404) {
                prefs.removePendingAck(callId)
            } else {
                prefs.addPendingAck(callId)
            }
        }
        ToaServiceState.update { it.copy(pendingAckCount = prefs.getPendingAcks().size) }
    }

    private fun acquireLocks() {
        try {
            if (cpuWakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                cpuWakeLock = pm.newWakeLock(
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

    private fun releaseLocks() {
        try {
            if (cpuWakeLock?.isHeld == true) cpuWakeLock?.release()
        } catch (_: Exception) {
        }
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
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

        @Volatile
        var isRunning: Boolean = false
            private set
    }
}
