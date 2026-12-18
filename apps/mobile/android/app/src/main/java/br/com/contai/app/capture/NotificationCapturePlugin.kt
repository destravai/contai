package br.com.contai.app.capture

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Ponte com o app web (mesmo bundle do PWA). Só expõe o necessário para consentimento e revisão. */
@CapacitorPlugin(name = "NotificationCapture")
class NotificationCapturePlugin : Plugin() {

    override fun load() {
        CaptureRepository.init(context)
        CaptureRepository.onCaptured = { c ->
            notifyListeners("captureQueued", JSObject().put("id", c.id).put("packageName", c.packageName))
        }
    }

    override fun handleOnDestroy() {
        CaptureRepository.onCaptured = null
    }

    private fun listenerEnabled(): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

    private fun installed(pkg: String): Boolean = try {
        context.packageManager.getPackageInfo(pkg, 0)
        true
    } catch (e: PackageManager.NameNotFoundException) {
        false
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val rules = CaptureRepository.rules(context)
        val settings = CaptureRepository.settings(context)
        val apps = JSArray()
        // Só os pacotes do catálogo são consultados; o app não lista os demais apps instalados.
        rules.catalog.forEach { (pkg, name) ->
            apps.put(
                JSObject()
                    .put("packageName", pkg)
                    .put("displayName", name)
                    .put("installed", installed(pkg))
                    .put("enabled", pkg in CaptureRepository.allowlist),
            )
        }
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        call.resolve(
            JSObject()
                .put("supported", true)
                .put("listenerEnabled", listenerEnabled())
                .put("installId", settings.installId)
                .put("deviceId", settings.deviceId)
                .put("model", "${Build.MANUFACTURER} ${Build.MODEL}".take(80))
                .put("appVersion", info.versionName ?: "")
                .put("androidVersion", Build.VERSION.SDK_INT)
                .put("rulesVersion", rules.version)
                .put("pendingCount", CaptureRepository.store(context).all().size)
                .put("apps", apps),
        )
    }

    @PluginMethod
    fun setDeviceId(call: PluginCall) {
        CaptureRepository.settings(context).deviceId = call.getString("deviceId")
        call.resolve()
    }

    @PluginMethod
    fun setAppEnabled(call: PluginCall) {
        val pkg = call.getString("packageName") ?: return call.reject("packageName obrigatório")
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled obrigatório")
        try {
            val next = CaptureRepository.setAppEnabled(context, pkg, enabled)
            call.resolve(JSObject().put("allowlist", JSArray(next.toList())))
        } catch (e: IllegalArgumentException) {
            call.reject(e.message)
        }
    }

    @PluginMethod
    fun revokeAll(call: PluginCall) {
        CaptureRepository.revokeAll(context)
        // Desliga o serviço agora; o usuário ainda pode desligar o acesso nas configurações do Android.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) ContaiNotificationListener.instance?.requestUnbind()
        call.resolve()
    }

    @PluginMethod
    fun listCaptures(call: PluginCall) {
        val items = JSArray()
        CaptureRepository.store(context).all().forEach { items.put(it.toJson()) }
        call.resolve(JSObject().put("captures", items))
    }

    @PluginMethod
    fun removeCaptures(call: PluginCall) {
        val ids = call.getArray("ids")?.toList<String>() ?: emptyList()
        val removed = CaptureRepository.store(context).remove(ids)
        call.resolve(JSObject().put("removed", removed))
    }

    @PluginMethod
    fun openListenerSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    /** "Informações do app": onde fica "Permitir configurações restritas" (APK fora da Play Store). */
    @PluginMethod
    fun openAppDetails(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }
}
