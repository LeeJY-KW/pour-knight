package io.github.leejykw.pourknight;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlayGamesPlugin.class); // local plugin: js/playgames.js
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
