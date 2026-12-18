package br.com.contai.app.capture

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Serviço de acesso a notificações. Só existe enquanto o usuário mantiver a permissão ligada nas
 * configurações do Android. Regra principal: notificação de app fora da allowlist é ignorada antes
 * de qualquer leitura de conteúdo.
 */
class ContaiNotificationListener : NotificationListenerService() {

    override fun onListenerConnected() {
        instance = this
        CaptureRepository.init(this)
        CaptureRepository.store(this).prune()
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
        // Alguns fabricantes desligam o serviço; pede ao sistema para religar.
        requestRebind(android.content.ComponentName(this, ContaiNotificationListener::class.java))
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        // 1) Allowlist: nem lê `extras` de quem não foi autorizado.
        val rules = CaptureRepository.rules(this)
        if (!CaptureFilter.isAllowed(sbn.packageName, CaptureRepository.allowlist, rules)) return

        val n = sbn.notification ?: return
        // Resumos de grupo e notificações fixas (ex.: "app em execução") não são movimentações.
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (sbn.isOngoing) return

        // 2) Só título e texto. Nada de imagens, ações, contatos ou outros extras.
        val extras = n.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.take(200)
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString()?.take(1000)

        // 3) Guarda só o que parece financeiro e não foi negado.
        if (CaptureFilter.decide(title, text, rules) != CaptureDecision.KEEP) return

        val capture = StoredCapture(
            id = StoredCapture.fingerprint(sbn.packageName, sbn.key, sbn.postTime, title, text),
            packageName = sbn.packageName,
            postedAt = sbn.postTime,
            title = title,
            text = text,
            capturedAt = System.currentTimeMillis(),
        )
        if (CaptureRepository.store(this).add(capture)) {
            CaptureRepository.onCaptured?.invoke(capture)
        }
    }

    companion object {
        @Volatile var instance: ContaiNotificationListener? = null
            private set
    }
}
