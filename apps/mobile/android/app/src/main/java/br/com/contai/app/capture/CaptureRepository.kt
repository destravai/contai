package br.com.contai.app.capture

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.File
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Arquivo cifrado com AES-256-GCM; a chave fica no Android Keystore e nunca sai do aparelho.
 * Fica em `noBackupFilesDir`: não vai para o backup do Google.
 */
class KeystoreBlobStorage(context: Context, name: String) : BlobStorage {
    private val file = File(context.noBackupFilesDir, name)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    override fun read(): ByteArray? {
        if (!file.exists()) return null
        val all = file.readBytes()
        if (all.size <= IV_SIZE) return null
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, all.copyOfRange(0, IV_SIZE)))
        return cipher.doFinal(all.copyOfRange(IV_SIZE, all.size))
    }

    override fun write(bytes: ByteArray) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeBytes(cipher.iv + cipher.doFinal(bytes))
        if (!tmp.renameTo(file)) {
            file.delete()
            tmp.renameTo(file)
        }
    }

    override fun clear() {
        file.delete()
    }

    private companion object {
        const val KEY_ALIAS = "contai_capture_key"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_SIZE = 12
    }
}

/** Ajustes do aparelho que não são segredo: allowlist, id da instalação e id do dispositivo no servidor. */
class CaptureSettings(private val prefs: SharedPreferences) {
    val installId: String
        get() = prefs.getString(KEY_INSTALL, null) ?: UUID.randomUUID().toString().also {
            prefs.edit().putString(KEY_INSTALL, it).apply()
        }

    var deviceId: String?
        get() = prefs.getString(KEY_DEVICE, null)
        set(value) = prefs.edit().putString(KEY_DEVICE, value).apply()

    var allowlist: Set<String>
        get() = prefs.getStringSet(KEY_ALLOW, emptySet())!!.toSet()
        set(value) = prefs.edit().putStringSet(KEY_ALLOW, value.toSet()).apply()

    private companion object {
        const val KEY_INSTALL = "install_id"
        const val KEY_DEVICE = "device_id"
        const val KEY_ALLOW = "allowlist"
    }
}

/** Ponto único usado pelo serviço e pelo plugin. */
object CaptureRepository {
    @Volatile private var rules: CaptureRules? = null
    @Volatile private var store: CaptureStore? = null
    @Volatile private var settings: CaptureSettings? = null

    /** Allowlist em memória: o serviço consulta a cada notificação sem tocar no disco. */
    @Volatile var allowlist: Set<String> = emptySet()
        private set

    /** Avisado quando uma captura entra na fila (o plugin repassa ao app web). */
    @Volatile var onCaptured: ((StoredCapture) -> Unit)? = null

    @Synchronized
    fun init(context: Context) {
        if (rules != null) return
        val app = context.applicationContext
        rules = CaptureRules.parse(app.assets.open("capture-rules.json").bufferedReader().use { it.readText() })
        store = CaptureStore(KeystoreBlobStorage(app, "captures.bin"))
        settings = CaptureSettings(app.getSharedPreferences("contai_capture", Context.MODE_PRIVATE))
        // Só pacotes do catálogo valem, mesmo que algo estranho tenha sido gravado.
        allowlist = settings!!.allowlist.filter { it in rules!!.catalog }.toSet()
    }

    fun rules(context: Context): CaptureRules { init(context); return rules!! }
    fun store(context: Context): CaptureStore { init(context); return store!! }
    fun settings(context: Context): CaptureSettings { init(context); return settings!! }

    @Synchronized
    fun setAppEnabled(context: Context, packageName: String, enabled: Boolean): Set<String> {
        init(context)
        require(packageName in rules!!.catalog) { "Aplicativo fora do catálogo" }
        val next = if (enabled) allowlist + packageName else allowlist - packageName
        settings!!.allowlist = next
        allowlist = next
        // Revogou: apaga na hora o que já tinha sido guardado desse app.
        if (!enabled) store!!.removePackage(packageName)
        return next
    }

    @Synchronized
    fun revokeAll(context: Context) {
        init(context)
        settings!!.allowlist = emptySet()
        allowlist = emptySet()
        store!!.purge()
    }
}
