package br.com.contai.app.capture

import java.text.Normalizer
import org.json.JSONObject

/**
 * Regras que o serviço usa para decidir o que guardar. Vêm de `assets/capture-rules.json`, cópia de
 * `packages/capture-parser/rules/capture-rules.json` (a mesma fonte que o app web usa na revisão).
 */
data class CaptureRules(
    val version: Int,
    val financialKeywords: List<String>,
    val declinedKeywords: List<String>,
    /** Catálogo fechado: só estes pacotes podem entrar na allowlist. */
    val catalog: Map<String, String>,
) {
    companion object {
        fun parse(json: String): CaptureRules {
            val o = JSONObject(json)
            fun strings(key: String): List<String> {
                val a = o.getJSONArray(key)
                return List(a.length()) { fold(a.getString(it)) }
            }
            val apps = o.getJSONArray("apps")
            val catalog = LinkedHashMap<String, String>()
            for (i in 0 until apps.length()) {
                val app = apps.getJSONObject(i)
                if (app.optString("status") != "disabled") {
                    catalog[app.getString("package")] = app.getString("displayName")
                }
            }
            return CaptureRules(o.getInt("version"), strings("financialKeywords"), strings("declinedKeywords"), catalog)
        }

        private val MARKS = Regex("\\p{Mn}+")
        private val SPACES = Regex("\\s+")

        /** Minúsculas, sem acentos e com espaços simples (igual a `fold` do capture-parser). */
        fun fold(text: String): String =
            Normalizer.normalize(text, Normalizer.Form.NFD)
                .replace(MARKS, "")
                .lowercase()
                .replace(SPACES, " ")
                .trim()
    }
}

/** Decisão sobre uma notificação de um app já autorizado. */
enum class CaptureDecision { KEEP, NOT_FINANCIAL, DECLINED }

object CaptureFilter {
    /**
     * Primeiro filtro, antes de ler qualquer conteúdo: o pacote precisa estar no catálogo e na
     * allowlist que o usuário autorizou neste aparelho.
     */
    fun isAllowed(packageName: String, allowlist: Set<String>, rules: CaptureRules): Boolean =
        packageName in allowlist && packageName in rules.catalog

    /** Guarda só o que parece financeiro e não é compra negada/recusada. */
    fun decide(title: String?, text: String?, rules: CaptureRules): CaptureDecision {
        val t = CaptureRules.fold(listOfNotNull(title, text).joinToString(" · "))
        if (t.isEmpty() || rules.financialKeywords.none { t.contains(it) }) return CaptureDecision.NOT_FINANCIAL
        if (rules.declinedKeywords.any { t.contains(it) }) return CaptureDecision.DECLINED
        return CaptureDecision.KEEP
    }
}
