package br.com.contai.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import br.com.contai.app.capture.NotificationCapturePlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin local de captura de notificações (precisa ser registrado antes do super.onCreate).
        registerPlugin(NotificationCapturePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
