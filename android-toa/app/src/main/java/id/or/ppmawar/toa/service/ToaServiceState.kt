package id.or.ppmawar.toa.service

import id.or.ppmawar.toa.data.PanggilanItem
import id.or.ppmawar.toa.data.ToaServiceSnapshot
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object ToaServiceState {

    private const val MAX_LOG_LINES = 18

    private val _snapshot = MutableStateFlow(ToaServiceSnapshot())
    val snapshot: StateFlow<ToaServiceSnapshot> = _snapshot.asStateFlow()

    private val _recentCalls = MutableStateFlow<List<PanggilanItem>>(emptyList())
    val recentCalls: StateFlow<List<PanggilanItem>> = _recentCalls.asStateFlow()

    fun update(transform: (ToaServiceSnapshot) -> ToaServiceSnapshot) {
        _snapshot.update(transform)
    }

    fun appendLog(message: String) {
        val stamp = SimpleDateFormat("HH:mm:ss", Locale("id", "ID")).format(Date())
        val line = "$stamp  $message"
        _snapshot.update { current ->
            val updated = (listOf(line) + current.diagnosticLogs).take(MAX_LOG_LINES)
            current.copy(diagnosticLogs = updated)
        }
    }

    fun pushCallLog(item: PanggilanItem) {
        _recentCalls.update { current ->
            val filtered = current.filterNot { it.id > 0 && it.id == item.id }
            (listOf(item) + filtered).take(40)
        }
    }

    fun replaceCallLogs(items: List<PanggilanItem>) {
        _recentCalls.value = items.take(40)
    }
}
