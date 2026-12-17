package io.github.leejykw.pourknight;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.SnapshotsClient;
import com.google.android.gms.games.snapshot.Snapshot;
import com.google.android.gms.games.snapshot.SnapshotMetadataChange;
import com.google.android.gms.tasks.Task;
import java.nio.charset.StandardCharsets;

/**
 * Google Play Games Services (v2) bridge for the web game: sign-in, achievements,
 * leaderboards and one cloud save slot (Saved Games). Called from js/playgames.js.
 *
 * Everything is disabled until res/values/games-ids.xml holds the real
 * game_services_project_id from Play Console.
 */
@CapacitorPlugin(name = "PlayGames")
public class PlayGamesPlugin extends Plugin {

    private static final int RC_PLAY_GAMES_UI = 9001;
    private static final int CONFLICT_RETRIES = 3;

    static boolean isConfigured(Context context) {
        String id = context.getString(R.string.game_services_project_id).trim();
        return id.matches("\\d{6,}") && !id.matches("0+");
    }

    private boolean ready(PluginCall call) {
        if (!isConfigured(getContext())) {
            call.reject("Play Games is not configured", "NOT_CONFIGURED");
            return false;
        }
        if (getActivity() == null) {
            call.reject("No activity", "NO_ACTIVITY");
            return false;
        }
        return true;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", isConfigured(getContext()));
        call.resolve(r);
    }

    // ---- sign-in (v2 signs in automatically at launch; signIn() is the manual retry)

    @PluginMethod
    public void status(PluginCall call) {
        if (!ready(call)) return;
        PlayGames.getGamesSignInClient(getActivity()).isAuthenticated()
            .addOnCompleteListener(t -> resolvePlayer(call, t.isSuccessful() && t.getResult().isAuthenticated()));
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        if (!ready(call)) return;
        PlayGames.getGamesSignInClient(getActivity()).signIn()
            .addOnCompleteListener(t -> resolvePlayer(call, t.isSuccessful() && t.getResult().isAuthenticated()));
    }

    private void resolvePlayer(PluginCall call, boolean signedIn) {
        JSObject r = new JSObject();
        r.put("signedIn", signedIn);
        Activity activity = getActivity();
        if (!signedIn || activity == null) {
            call.resolve(r);
            return;
        }
        PlayGames.getPlayersClient(activity).getCurrentPlayer().addOnCompleteListener(t -> {
            if (t.isSuccessful() && t.getResult() != null) r.put("name", t.getResult().getDisplayName());
            call.resolve(r);
        });
    }

    // ---- achievements and leaderboards

    @PluginMethod
    public void unlockAchievement(PluginCall call) {
        if (!ready(call)) return;
        String id = call.getString("id");
        if (id == null || id.isEmpty()) {
            call.reject("Missing id");
            return;
        }
        PlayGames.getAchievementsClient(getActivity()).unlock(id);
        call.resolve();
    }

    @PluginMethod
    public void submitScore(PluginCall call) {
        if (!ready(call)) return;
        String id = call.getString("id");
        Long score = call.getLong("score");
        if (id == null || id.isEmpty() || score == null) {
            call.reject("Missing id or score");
            return;
        }
        PlayGames.getLeaderboardsClient(getActivity()).submitScore(id, score);
        call.resolve();
    }

    @PluginMethod
    public void showAchievements(PluginCall call) {
        if (!ready(call)) return;
        PlayGames.getAchievementsClient(getActivity()).getAchievementsIntent()
            .addOnCompleteListener(t -> launch(call, t));
    }

    @PluginMethod
    public void showLeaderboards(PluginCall call) {
        if (!ready(call)) return;
        PlayGames.getLeaderboardsClient(getActivity()).getAllLeaderboardsIntent()
            .addOnCompleteListener(t -> launch(call, t));
    }

    private void launch(PluginCall call, Task<Intent> t) {
        Activity activity = getActivity();
        if (t.isSuccessful() && t.getResult() != null && activity != null) {
            activity.startActivityForResult(t.getResult(), RC_PLAY_GAMES_UI);
            call.resolve();
        } else {
            call.reject("Could not open Play Games", "UI_FAILED");
        }
    }

    // ---- cloud save: one Saved Games slot holding the progress JSON

    private interface SnapshotCallback {
        void opened(SnapshotsClient client, Snapshot snapshot);
        void failed(Exception e);
    }

    private void openSnapshot(String name, SnapshotCallback cb) {
        SnapshotsClient client = PlayGames.getSnapshotsClient(getActivity());
        client.open(name, true, SnapshotsClient.RESOLUTION_POLICY_MOST_RECENTLY_MODIFIED)
            .addOnCompleteListener(t -> handleOpen(client, t, CONFLICT_RETRIES, cb));
    }

    private void handleOpen(SnapshotsClient client, Task<SnapshotsClient.DataOrConflict<Snapshot>> t,
                            int retries, SnapshotCallback cb) {
        if (!t.isSuccessful()) {
            cb.failed(t.getException());
            return;
        }
        SnapshotsClient.DataOrConflict<Snapshot> res = t.getResult();
        if (!res.isConflict()) {
            cb.opened(client, res.getData());
            return;
        }
        if (retries <= 0) {
            cb.failed(new Exception("Unresolved save conflict"));
            return;
        }
        // keep the most recently modified copy (the game itself does a 3-way check in JS)
        SnapshotsClient.SnapshotConflict conflict = res.getConflict();
        client.resolveConflict(conflict.getConflictId(), conflict.getSnapshot())
            .addOnCompleteListener(t2 -> handleOpen(client, t2, retries - 1, cb));
    }

    @PluginMethod
    public void loadSave(PluginCall call) {
        if (!ready(call)) return;
        String name = call.getString("name", "save");
        openSnapshot(name, new SnapshotCallback() {
            @Override
            public void opened(SnapshotsClient client, Snapshot snapshot) {
                JSObject r = new JSObject();
                try {
                    byte[] bytes = snapshot.getSnapshotContents().readFully();
                    if (bytes != null && bytes.length > 0) r.put("data", new String(bytes, StandardCharsets.UTF_8));
                } catch (Exception e) {
                    client.discardAndClose(snapshot);
                    call.reject("Could not read the save", "READ_FAILED", e);
                    return;
                }
                client.discardAndClose(snapshot);
                call.resolve(r);
            }

            @Override
            public void failed(Exception e) {
                call.reject("Could not open the save", "OPEN_FAILED", e);
            }
        });
    }

    @PluginMethod
    public void writeSave(PluginCall call) {
        if (!ready(call)) return;
        String name = call.getString("name", "save");
        String data = call.getString("data");
        String description = call.getString("description", "Pour Knight");
        if (data == null) {
            call.reject("Missing data");
            return;
        }
        openSnapshot(name, new SnapshotCallback() {
            @Override
            public void opened(SnapshotsClient client, Snapshot snapshot) {
                snapshot.getSnapshotContents().writeBytes(data.getBytes(StandardCharsets.UTF_8));
                SnapshotMetadataChange change = new SnapshotMetadataChange.Builder()
                    .setDescription(description)
                    .build();
                client.commitAndClose(snapshot, change).addOnCompleteListener(t -> {
                    if (t.isSuccessful()) call.resolve();
                    else call.reject("Could not write the save", "WRITE_FAILED", t.getException());
                });
            }

            @Override
            public void failed(Exception e) {
                call.reject("Could not open the save", "OPEN_FAILED", e);
            }
        });
    }
}
