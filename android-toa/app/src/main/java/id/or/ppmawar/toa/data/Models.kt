package id.or.ppmawar.toa.data

data class ToaUser(
    val id: Int,
    val username: String,
    val nama: String,
    val role: String,
    val asrama: String,
    val lockedAsrama: String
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
    val jenisSuara: String = "pria",
    val status: String = "pending",
    val jamPanggilan: String = "",
    val namaPemanggil: String = ""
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
    val diagnosticLogs: List<String> = emptyList()
)
