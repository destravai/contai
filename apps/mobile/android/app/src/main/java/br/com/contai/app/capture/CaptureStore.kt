package br.com.contai.app.capture

import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

/** Notificação guardada para o usuário revisar no app. Fica só no aparelho, cifrada. */
data class StoredCapture(
    /** sha256 hex de pacote + chave + horário + conteúdo: mesmo valor em todas as leituras. */
    val id: String,
    val packageName: String,
    val postedAt: Long,
    val title: String?,
    val text: String?,
    val capturedAt: Long,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("packageName", packageName)
        .put("postedAt", postedAt)
        .put("title", title ?: JSONObject.NULL)
        .put("text", text ?: JSONObject.NULL)
        .put("capturedAt", capturedAt)

    companion object {
        fun fromJson(o: JSONObject) = StoredCapture(
            id = o.getString("id"),
            packageName = o.getString("packageName"),
            postedAt = o.getLong("postedAt"),
            title = if (o.isNull("title")) null else o.getString("title"),
            text = if (o.isNull("text")) null else o.getString("text"),
            capturedAt = o.getLong("capturedAt"),
        )

        fun fingerprint(packageName: String, key: String, postedAt: Long, title: String?, text: String?): String {
            val raw = listOf(packageName, key, postedAt.toString(), title.orEmpty(), text.orEmpty()).joinToString("\u0000")
            return MessageDigest.getInstance("SHA-256").digest(raw.toByteArray(Charsets.UTF_8))
                .joinToString("") { "%02x".format(it) }
        }
    }
}

/** Onde os bytes (já cifrados ou não) são lidos e gravados. Em testes, memória. */
interface BlobStorage {
    fun read(): ByteArray?
    fun write(bytes: ByteArray)
    fun clear()
}

/**
 * Fila local de capturas para revisão. Regras de minimização:
 * - no máximo [MAX_ENTRIES] itens (os mais antigos saem primeiro);
 * - nada fica mais de [RETENTION_MS] (72 h), revisado ou não;
 * - a mesma notificação (mesmo id) não entra duas vezes.
 */
class CaptureStore(private val storage: BlobStorage, private val now: () -> Long = System::currentTimeMillis) {
    companion object {
        const val MAX_ENTRIES = 100
        const val RETENTION_MS = 72L * 60 * 60 * 1000
    }

    @Synchronized
    fun all(): List<StoredCapture> {
        val fresh = load().filter { now() - it.capturedAt < RETENTION_MS }
        return fresh.sortedBy { it.postedAt }
    }

    /** Devolve `true` se entrou (não era repetida). */
    @Synchronized
    fun add(capture: StoredCapture): Boolean {
        val current = all()
        if (current.any { it.id == capture.id }) return false
        save((current + capture).sortedBy { it.postedAt }.takeLast(MAX_ENTRIES))
        return true
    }

    @Synchronized
    fun remove(ids: Collection<String>): Int {
        val current = all()
        val kept = current.filterNot { it.id in ids }
        save(kept)
        return current.size - kept.size
    }

    @Synchronized
    fun removePackage(packageName: String) {
        save(all().filterNot { it.packageName == packageName })
    }

    @Synchronized
    fun purge() = storage.clear()

    /** Aplica a retenção (chamado ao abrir e ao capturar). */
    @Synchronized
    fun prune() = save(all())

    private fun load(): List<StoredCapture> {
        val bytes = storage.read() ?: return emptyList()
        return try {
            val a = JSONArray(String(bytes, Charsets.UTF_8))
            List(a.length()) { StoredCapture.fromJson(a.getJSONObject(it)) }
        } catch (e: Exception) {
            // Conteúdo ilegível (ex.: chave do Keystore perdida): descarta em vez de travar a captura.
            emptyList()
        }
    }

    private fun save(items: List<StoredCapture>) {
        if (items.isEmpty()) {
            storage.clear()
            return
        }
        val a = JSONArray()
        items.forEach { a.put(it.toJson()) }
        storage.write(a.toString().toByteArray(Charsets.UTF_8))
    }
}
