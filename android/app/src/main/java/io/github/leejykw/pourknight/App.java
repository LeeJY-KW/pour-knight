package io.github.leejykw.pourknight;

import android.app.Application;
import com.google.android.gms.games.PlayGamesSdk;

public class App extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        // Play Games Services must be initialized in Application.onCreate.
        // Skipped until the real project id is filled in (see res/values/games-ids.xml).
        if (PlayGamesPlugin.isConfigured(this)) PlayGamesSdk.initialize(this);
    }
}
