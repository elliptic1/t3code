package expo.modules.t3nativecontrols

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import java.io.File
import kotlin.concurrent.thread

private const val PROGRESS_CHANNEL = "t3-apk-download"
private const val RESULT_CHANNEL = "t3-apk-install"
private const val PROGRESS_NOTIFICATION = 7344
private const val RESULT_NOTIFICATION = 7345
private const val EXTRA_URL = "url"
private const val EXTRA_NAME = "name"
private const val PREFERENCES = "t3-apk-install"
private const val UPDATING_SELF = "updating-self"

// Longer than any download can last: the server's signed URL expires after an hour.
private const val WAKE_LOCK_MS = 60 * 60_000L

/**
 * Downloads an APK and hands it to PackageInstaller from a foreground service, so both finish
 * after the user leaves the app.
 */
class ApkInstallService : Service() {
  @Volatile private var download: ApkDownload? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_CANCEL) {
      download?.cancel() ?: stopSelf(startId)
      return START_NOT_STICKY
    }
    val url = intent?.getStringExtra(EXTRA_URL)
    val name = intent?.getStringExtra(EXTRA_NAME) ?: "app.apk"
    ApkInstall.ensureChannels(this)
    ServiceCompat.startForeground(
      this,
      PROGRESS_NOTIFICATION,
      progressNotification("Downloading $name", -1),
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
    )
    if (url == null) {
      finish()
    } else {
      thread(name = "apk-install") { run(url, name) }
    }
    return START_NOT_STICKY
  }

  // Android 15 caps data sync services and crashes the app if one outlives this call.
  override fun onTimeout(startId: Int, fgsType: Int) {
    download?.cancel()
    ApkInstall.notifyResult(this, "Couldn't install the APK", "The download took too long.", null)
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  @Suppress("TooGenericExceptionCaught") // Any failure becomes a notification.
  private fun run(url: String, name: String) {
    val directory = File(cacheDir, "apk-install")
    val wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "t3code:apk-install")
    try {
      wakeLock.acquire(WAKE_LOCK_MS)
      // Only one install runs at a time, so anything here is left over from a killed process.
      directory.deleteRecursively()
      directory.mkdirs()
      val file = File(directory, "base.apk")
      val current = ApkDownload(url, file, onProgress = progressReporter(name))
      download = current
      if (current.run()) {
        show(progressNotification("Installing $name", -1, cancellable = false))
        ApkInstall.commit(this, file, name)
      }
    } catch (error: Exception) {
      Log.w("T3ApkInstall", "APK install failed", error)
      ApkInstall.notifyResult(this, "Couldn't install $name", error.message, null)
    } finally {
      directory.deleteRecursively()
      if (wakeLock.isHeld) wakeLock.release()
      finish()
    }
  }

  private fun finish() {
    download = null
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    // Not by start id: Cancel arrives as a newer start, which would keep the service alive.
    stopSelf()
    running = false
  }

  private fun progressReporter(name: String): (Long, Long) -> Unit {
    var shownPercent = -1
    var shownAt = 0L
    return { received, total ->
      val percent = if (total > 0) (received * 100 / total).toInt() else -1
      val now = SystemClock.elapsedRealtime()
      // Android drops notification updates that arrive too quickly.
      if (percent != shownPercent && now - shownAt > 500) {
        shownPercent = percent
        shownAt = now
        show(progressNotification("Downloading $name", percent))
      }
    }
  }

  private fun show(notification: Notification) =
    getSystemService(NotificationManager::class.java).notify(PROGRESS_NOTIFICATION, notification)

  private fun progressNotification(title: String, percent: Int, cancellable: Boolean = true): Notification {
    val builder = NotificationCompat.Builder(this, PROGRESS_CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(title)
      .setProgress(100, percent.coerceAtLeast(0), percent < 0)
      .setContentIntent(ApkInstall.openAppIntent(this, packageName))
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
    if (cancellable) {
      val cancel = Intent(this, ApkInstallService::class.java).setAction(ACTION_CANCEL)
      builder.addAction(0, "Cancel", PendingIntent.getService(this, 0, cancel, PendingIntent.FLAG_IMMUTABLE))
    }
    return builder.build()
  }

  companion object {
    private const val ACTION_CANCEL = "expo.modules.t3nativecontrols.APK_CANCEL"

    // Set before the service starts so a second tap is refused rather than queued.
    @Volatile private var running = false

    @Synchronized
    fun start(context: Context, url: String, name: String) {
      check(!running) { "Another APK is already downloading." }
      running = true
      try {
        ContextCompat.startForegroundService(
          context,
          Intent(context, ApkInstallService::class.java).putExtra(EXTRA_URL, url).putExtra(EXTRA_NAME, name)
        )
      } catch (error: RuntimeException) {
        running = false
        throw error
      }
    }
  }
}

/** Receives install results, and the broadcast that follows T3 Code replacing itself. */
class ApkInstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_MY_PACKAGE_REPLACED -> ApkInstall.onSelfReplaced(context)
      AppUpdate.ACTION_INSTALL_UPDATE -> installUpdate(context.applicationContext)
      else -> ApkInstall.onStatus(context, intent)
    }
  }

  @Suppress("TooGenericExceptionCaught") // Any failure becomes a notification.
  private fun installUpdate(context: Context) {
    val pending = goAsync()
    thread(name = "app-update-install") {
      try {
        AppUpdate.install(context)
      } catch (error: Exception) {
        ApkInstall.notifyResult(context, "Couldn't update T3 Code", error.message, null)
      } finally {
        pending.finish()
      }
    }
  }
}

internal object ApkInstall {
  private class Confirmation(val sessionId: Int, val intent: Intent)

  @Volatile var appVisible = false
    private set

  @Volatile private var pending: Confirmation? = null

  fun onAppHidden() {
    appVisible = false
  }

  /** Android blocks a hidden app from opening the confirmation, so open a waiting one on return. */
  fun onAppVisible(context: Context) {
    appVisible = true
    val waiting = pending ?: return
    pending = null
    // The notification may already have been used to finish or decline this session.
    if (context.packageManager.packageInstaller.getSessionInfo(waiting.sessionId) == null) return
    cancelResult(context)
    context.startActivity(waiting.intent)
  }

  @Suppress("TooGenericExceptionCaught") // Abandon the session before rethrowing.
  fun commit(context: Context, file: File, name: String, appUpdate: Boolean = false) {
    val updatesSelf =
      context.packageManager.getPackageArchiveInfo(file.path, 0)?.packageName == context.packageName
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    // Updating T3 Code closes it, so ask first while someone is using it, unless they just chose to.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && (appUpdate || !(updatesSelf && appVisible))) {
      params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    // Android then refuses any other package, and checks the signature against the installed app.
    if (appUpdate) params.setAppPackageName(context.packageName)
    val sessionId = installer.createSession(params)
    try {
      installer.openSession(sessionId).use { session ->
        session.openWrite("base.apk", 0, file.length()).use { output ->
          file.inputStream().use { it.copyTo(output) }
          session.fsync(output)
        }
        setUpdatingSelf(context, updatesSelf)
        // Mutable so the system can attach the status extras.
        val callback = PendingIntent.getBroadcast(
          context,
          sessionId,
          Intent(context, ApkInstallReceiver::class.java).putExtra(EXTRA_NAME, name),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )
        session.commit(callback.intentSender)
      }
    } catch (error: Exception) {
      setUpdatingSelf(context, false)
      installer.abandonSession(sessionId)
      throw error
    }
  }

  fun onStatus(context: Context, intent: Intent) {
    val name = intent.getStringExtra(EXTRA_NAME) ?: "the APK"
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      val confirmation = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
        ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) ?: return
      if (appVisible) {
        context.startActivity(confirmation)
      } else {
        pending = Confirmation(intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1), confirmation)
        notifyResult(context, "$name is ready", "Tap to install.", activityIntent(context, confirmation))
      }
      return
    }
    pending = null
    setUpdatingSelf(context, false)
    when (status) {
      PackageInstaller.STATUS_SUCCESS -> onInstalled(context, name, intent)
      PackageInstaller.STATUS_FAILURE_ABORTED -> cancelResult(context)
      PackageInstaller.STATUS_FAILURE_CONFLICT -> notifyResult(
        context,
        "Couldn't install $name",
        "A differently signed copy of this app is installed. Uninstall it, then try again.",
        null
      )
      else -> notifyResult(
        context,
        "Couldn't install $name",
        intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE),
        null
      )
    }
  }

  /** The old process died with the install, so only a stored flag tells this from other updates. */
  fun onSelfReplaced(context: Context) {
    val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    if (!preferences.getBoolean(UPDATING_SELF, false)) return
    setUpdatingSelf(context, false)
    notifyResult(context, "T3 Code is updated", "Tap to open.", openAppIntent(context, context.packageName))
  }

  private fun onInstalled(context: Context, name: String, intent: Intent) {
    val packageName = intent.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME)
    val launch = packageName?.let(context.packageManager::getLaunchIntentForPackage)
    if (launch != null && appVisible) {
      cancelResult(context)
      context.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } else {
      notifyResult(
        context,
        "Installed $name",
        if (launch != null) "Tap to open." else null,
        launch?.let { activityIntent(context, it) }
      )
    }
  }

  fun openAppIntent(context: Context, packageName: String): PendingIntent? =
    context.packageManager.getLaunchIntentForPackage(packageName)?.let { activityIntent(context, it) }

  private fun activityIntent(context: Context, intent: Intent) = PendingIntent.getActivity(
    context,
    RESULT_NOTIFICATION,
    intent,
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(PROGRESS_CHANNEL, "APK downloads", NotificationManager.IMPORTANCE_LOW)
    )
    manager.createNotificationChannel(
      NotificationChannel(RESULT_CHANNEL, "APK installs", NotificationManager.IMPORTANCE_HIGH)
    )
  }

  fun notifyResult(context: Context, title: String, text: String?, tap: PendingIntent?) {
    ensureChannels(context)
    val notification = NotificationCompat.Builder(context, RESULT_CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(tap)
      .build()
    context.getSystemService(NotificationManager::class.java).notify(RESULT_NOTIFICATION, notification)
  }

  private fun cancelResult(context: Context) =
    context.getSystemService(NotificationManager::class.java).cancel(RESULT_NOTIFICATION)

  // Written synchronously because a self-update can kill this process right after the commit.
  private fun setUpdatingSelf(context: Context, value: Boolean) {
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
      .edit().putBoolean(UPDATING_SELF, value).commit()
  }
}
