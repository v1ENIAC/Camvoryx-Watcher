package net.camvoryx.watcher;

import android.app.Application;

public final class WatcherApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        IncidentReports.start(this);
    }
}
