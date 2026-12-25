package id.or.ppmawar.toa.data

data class ToaUser(
    val id: Int,
    val username: String,
    val nama: String,
    val role: String,
    val asrama: String,
    val lockedAsrama: String
)

data class TtsSegment(
    val bahasa: String,
    val teks: String
)

data class PanggilanItem(
    val id: Int,
    val santriNama: String,
    val santriNamaPanggilan: String = "",
    val namaKamar: String = "",
    val namaAsrama: String = "",
    val teksPanggilan: String,
    val tujuan: String = "",
    val pengulangan: Int = 1,
    val bahasa: String = "id",
    val segmenTts: List<TtsSegment> = emptyList(),
    val jenisSuara: String = "pria",
    val status: String = "pending",
    val jamPanggilan: String = "",
    val namaPemanggil: String = "",
    val tipePanggilan: String = "santri",
    val nadaBel: String = "chime_default",
    val modeSuara: String = "bell_and_tts",
    val volume: Float = -1f,
    val rate: Float = -1f,
    val rutinKey: String = ""
)

data class BellScheduleItem(
    val rutinKey: String,
    val label: String,
    val sumber: String,
    val tanggal: String,
    val jam: String,
    val triggerEpochMs: Long,
    val modeSuara: String,
    val nadaBel: String,
    val teksPanggilan: String,
    val bahasa: String,
    val segmenTts: List<TtsSegment> = emptyList(),
    val jenisSuara: String,
    val pengulangan: Int,
    val volume: Float,
    val rate: Float
)

data class BellSyncResponse(
    val scheduleVersion: String,
    val serverTimeMs: Long,
    val modeLibur: Boolean,
    val items: List<BellScheduleItem>
)

data class PollResult(
    val items: List<PanggilanItem>,
    val bellScheduleVersion: String = ""
)

data class LoginResult(
    val token: String,
    val user: ToaUser,
    val asramaList: List<String>
)

enum class ConnectionStatus {
    STOPPED,
    CONNECTING,
    ONLINE,
    RECONNECTING,
    OFFLINE,
    AUTH_ERROR
}

data class ToaServiceSnapshot(
    val serviceRunning: Boolean = false,
    val connectionStatus: ConnectionStatus = ConnectionStatus.STOPPED,
    val activeCall: PanggilanItem? = null,
    val queueSize: Int = 0,
    val totalPlayedSession: Int = 0,
    val lastHeartbeatTime: String = "-",
    val lastPollTime: String = "-",
    val lastError: String = "",
    val btKeepAliveActive: Boolean = false,
    val mediaSessionActive: Boolean = false,
    val screenOff: Boolean = false,
    val dozeActive: Boolean = false,
    val pendingAckCount: Int = 0,
    val nextBellTime: String = "",
    val nextBellLabel: String = "",
    val todayBellCount: Int = 0,
    val lastBellSyncTime: String = "-",
    val diagnosticLogs: List<String> = emptyList()
)
