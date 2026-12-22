package id.or.ppmawar.toa.ui

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import id.or.ppmawar.toa.R
import id.or.ppmawar.toa.data.ToaApiClient
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.databinding.ActivityLoginBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class LoginActivity : AppCompatActivity() {

    private lateinit var binding: ActivityLoginBinding
    private lateinit var prefs: ToaPrefs

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = ToaPrefs(this)

        if (prefs.isLoggedIn()) {
            openMainAndFinish()
            return
        }

        binding = ActivityLoginBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val bgDeep = ContextCompat.getColor(this, R.color.bg_deep)
        @Suppress("DEPRECATION")
        window.statusBarColor = bgDeep
        @Suppress("DEPRECATION")
        window.navigationBarColor = bgDeep
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !prefs.isDarkMode
            isAppearanceLightNavigationBars = !prefs.isDarkMode
        }

        ViewCompat.setOnApplyWindowInsetsListener(binding.loginRoot) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        binding.etServerUrl.setText(prefs.serverUrl)

        binding.tvToggleServer.setOnClickListener {
            val showing = binding.tilServerUrl.visibility == View.VISIBLE
            binding.tilServerUrl.visibility = if (showing) View.GONE else View.VISIBLE
        }

        binding.btnLogin.setOnClickListener {
            attemptLogin()
        }
    }

    private fun attemptLogin() {
        val username = binding.etUsername.text?.toString()?.trim().orEmpty()
        val password = binding.etPassword.text?.toString()?.trim().orEmpty()
        val serverUrlRaw = binding.etServerUrl.text?.toString()?.trim().orEmpty()
        val serverUrl = ToaPrefs.normalizeUrl(serverUrlRaw.ifBlank { ToaPrefs.DEFAULT_SERVER_URL })

        if (!serverUrl.startsWith("https://")) {
            showError("Alamat server wajib menggunakan HTTPS.")
            return
        }
        if (username.isBlank() || password.isBlank()) {
            showError("Username dan password wajib diisi.")
            return
        }

        setLoading(true)
        binding.tvError.visibility = View.GONE

        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                ToaApiClient.login(serverUrl, username, password)
            }
            setLoading(false)

            result.onSuccess { login ->
                prefs.serverUrl = serverUrl
                prefs.authToken = login.token
                prefs.user = login.user
                prefs.asramaList = login.asramaList
                prefs.selectedAsrama = if (login.user.lockedAsrama.isNotBlank()) {
                    login.user.lockedAsrama
                } else {
                    login.user.asrama
                }
                openMainAndFinish()
            }.onFailure { err ->
                showError(err.message ?: "Gagal masuk ke server. Periksa internet Anda.")
            }
        }
    }

    private fun setLoading(loading: Boolean) {
        binding.btnLogin.isEnabled = !loading
        binding.pbLoading.visibility = if (loading) View.VISIBLE else View.GONE
    }

    private fun showError(msg: String) {
        binding.tvError.text = msg
        binding.tvError.visibility = View.VISIBLE
    }

    private fun openMainAndFinish() {
        startActivity(Intent(this, MainActivity::class.java))
        finish()
    }
}
