package id.or.ppmawar.toa.ui

import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import id.or.ppmawar.toa.R
import id.or.ppmawar.toa.data.PanggilanItem
import id.or.ppmawar.toa.databinding.ItemCallLogBinding

class CallLogAdapter : ListAdapter<PanggilanItem, CallLogAdapter.ViewHolder>(DiffCallback) {

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): ViewHolder {
        val binding = ItemCallLogBinding.inflate(
            LayoutInflater.from(parent.context),
            parent,
            false
        )
        return ViewHolder(binding)
    }

    override fun onBindViewHolder(holder: ViewHolder, position: Int) {
        holder.bind(getItem(position))
    }

    class ViewHolder(private val binding: ItemCallLogBinding) : RecyclerView.ViewHolder(binding.root) {
        fun bind(item: PanggilanItem) {
            val ctx = binding.root.context
            binding.tvLogName.text = item.santriNama
            val meta = listOf(
                item.namaKamar,
                item.namaAsrama,
                item.tujuan.takeIf { it.isNotBlank() }?.let { "Menuju $it" }
            )
                .filterNotNull()
                .filter { it.isNotBlank() }
                .joinToString(" · ")
            binding.tvLogMeta.text = meta.ifBlank { item.teksPanggilan.take(80) }
            binding.tvLogTime.text = item.jamPanggilan.ifBlank { "-" }
            binding.tvLogStatus.text = item.status

            val statusColor = when (item.status.lowercase()) {
                "selesai" -> R.color.status_emerald
                "dibacakan" -> R.color.brand_amber
                else -> R.color.text_muted
            }
            binding.tvLogStatus.setTextColor(ContextCompat.getColor(ctx, statusColor))
            binding.ivLogIcon.setColorFilter(ContextCompat.getColor(ctx, statusColor))
        }
    }

    private object DiffCallback : DiffUtil.ItemCallback<PanggilanItem>() {
        override fun areItemsTheSame(oldItem: PanggilanItem, newItem: PanggilanItem): Boolean {
            return oldItem.id == newItem.id && oldItem.jamPanggilan == newItem.jamPanggilan
        }

        override fun areContentsTheSame(oldItem: PanggilanItem, newItem: PanggilanItem): Boolean {
            return oldItem == newItem
        }
    }
}
