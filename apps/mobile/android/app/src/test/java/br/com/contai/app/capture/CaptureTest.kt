package br.com.contai.app.capture

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// Testes das regras do serviço. Textos são exemplos construídos para exercitar as regras genéricas;
// não representam o formato de nenhum banco (padrões por banco só depois de calibrados).
class CaptureTest {
    private val rules = CaptureRules.parse(File("src/main/assets/capture-rules.json").readText())
    private val mp = "com.mercadopago.wallet"

    @Test
    fun catalogoTemSoOsTresAppsSuportados() {
        assertEquals(
            setOf("com.bradesco", "com.mercadopago.wallet", "com.google.android.apps.walletnfcrel"),
            rules.catalog.keys,
        )
    }

    @Test
    fun allowlistExigeAutorizacaoECatalogo() {
        assertFalse("não autorizado", CaptureFilter.isAllowed(mp, emptySet(), rules))
        assertTrue("autorizado", CaptureFilter.isAllowed(mp, setOf(mp), rules))
        // Mesmo que algo fora do catálogo apareça na allowlist, é ignorado.
        assertFalse("fora do catálogo", CaptureFilter.isAllowed("com.whatsapp", setOf("com.whatsapp"), rules))
    }

    @Test
    fun guardaSoOQueEFinanceiroENaoNegado() {
        assertEquals(CaptureDecision.KEEP, CaptureFilter.decide("Compra aprovada", "Valor R$ 10,00", rules))
        assertEquals(CaptureDecision.KEEP, CaptureFilter.decide("TRANSFERÊNCIA", null, rules))
        assertEquals(CaptureDecision.NOT_FINANCIAL, CaptureFilter.decide("Novidade", "Conheça o app", rules))
        assertEquals(CaptureDecision.NOT_FINANCIAL, CaptureFilter.decide(null, null, rules))
        assertEquals(CaptureDecision.DECLINED, CaptureFilter.decide("Compra negada", "R$ 20,00", rules))
        assertEquals(CaptureDecision.DECLINED, CaptureFilter.decide("Pagamento não autorizado", null, rules))
    }

    @Test
    fun foldIgualAoDoParserWeb() {
        assertEquals("transferencia debito", CaptureRules.fold("  TRANSFERÊNCIA   Débito "))
    }

    @Test
    fun fingerprintEstavelEHex() {
        val a = StoredCapture.fingerprint(mp, "k1", 1000, "t", "x")
        assertEquals(a, StoredCapture.fingerprint(mp, "k1", 1000, "t", "x"))
        assertNotEquals(a, StoredCapture.fingerprint(mp, "k1", 1001, "t", "x"))
        assertTrue(Regex("^[0-9a-f]{64}$").matches(a))
    }

    private class MemoryStorage : BlobStorage {
        var bytes: ByteArray? = null
        override fun read() = bytes
        override fun write(bytes: ByteArray) { this.bytes = bytes }
        override fun clear() { bytes = null }
    }

    private fun capture(id: String, postedAt: Long, capturedAt: Long, pkg: String = mp) =
        StoredCapture(id, pkg, postedAt, "Pix", "R$ 1,00", capturedAt)

    @Test
    fun filaNaoRepeteEOrdenaPorHorario() {
        var now = 10_000L
        val store = CaptureStore(MemoryStorage()) { now }
        assertTrue(store.add(capture("b", 2, now)))
        assertTrue(store.add(capture("a", 1, now)))
        assertFalse("repetida", store.add(capture("a", 1, now)))
        assertEquals(listOf("a", "b"), store.all().map { it.id })
    }

    @Test
    fun retencaoDe72HorasELimiteDeItens() {
        var now = 0L
        val storage = MemoryStorage()
        val store = CaptureStore(storage) { now }
        store.add(capture("velha", 1, 0))
        now = CaptureStore.RETENTION_MS
        store.add(capture("nova", 2, now))
        assertEquals(listOf("nova"), store.all().map { it.id })

        for (i in 0 until CaptureStore.MAX_ENTRIES + 5) store.add(capture("c$i", 100L + i, now))
        val all = store.all()
        assertEquals(CaptureStore.MAX_ENTRIES, all.size)
        assertEquals("c104", all.last().id)
    }

    @Test
    fun removerPorIdPorAppEApagarTudo() {
        val storage = MemoryStorage()
        val store = CaptureStore(storage) { 0L }
        store.add(capture("a", 1, 0))
        store.add(capture("b", 2, 0, pkg = "com.bradesco"))
        store.add(capture("c", 3, 0))
        assertEquals(1, store.remove(listOf("a", "x")))
        store.removePackage("com.bradesco")
        assertEquals(listOf("c"), store.all().map { it.id })
        store.purge()
        assertEquals(null, storage.bytes)
    }

    @Test
    fun conteudoIlegivelEDescartado() {
        val storage = MemoryStorage().apply { bytes = "lixo".toByteArray() }
        assertEquals(emptyList<StoredCapture>(), CaptureStore(storage) { 0L }.all())
    }
}
