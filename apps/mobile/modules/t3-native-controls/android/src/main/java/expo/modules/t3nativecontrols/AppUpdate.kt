package expo.modules.t3nativecontrols

import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import java.util.zip.ZipFile
import kotlin.concurrent.thread
import kotlin.concurrent.withLock
import org.json.JSONObject

private const val CHECK_JOB = 7346
private const val WATCH_JOB = 7347
private const val PREFERENCES = "t3-app-update"
private const val POLL_URL = "poll-url"
private const val READY_KEY = "ready-key"
private const val SKIPPED_KEY = "skipped-key"

/** Fetches a finished build while the app is closed. Android keeps what a stopped job downloaded. */
class AppUpdateJob : JobService() {
  @Volatile private var download: ApkDownload? = null

  override fun onStartJob(params: JobParameters): Boolean {
    thread(name = "app-update") {
      val retry = AppUpdate.fetch(applicationContext) { download = it }
      jobFinished(params, retry)
    }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    download?.cancel()
    return true
  }
}

/** Keeps the newest build of T3 Code downloaded, so installing it takes one tap. */
internal object AppUpdate {
  /** Told when the downloaded build changes. */
  @Volatile var onChange: (() -> Unit)? = null

  // The immediate and periodic jobs can overlap.
  private val fetching = ReentrantLock()

  /** Checks `pollUrl` now, and every 15 minutes while a build is `expected`. */
  fun watch(context: Context, pollUrl: String, expected: Boolean) {
    preferences(context).edit { putString(POLL_URL, pollUrl) }
    val jobs = context.getSystemService(JobScheduler::class.java)
    jobs.schedule(job(context, CHECK_JOB).build())
    if (!expected) {
      jobs.cancel(WATCH_JOB)
    } else if (jobs.getPendingJob(WATCH_JOB) == null) {
      jobs.schedule(job(context, WATCH_JOB).setPeriodic(TimeUnit.MINUTES.toMillis(15)).build())
    }
  }

  private fun job(context: Context, id: Int) = JobInfo.Builder(id, ComponentName(context, AppUpdateJob::class.java))
    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)

  /** The downloaded build, unless the app has since caught up with it. */
  fun readyKey(context: Context): String? {
    val key = preferences(context).getString(READY_KEY, null) ?: return null
    if (isNewer(context, readyFile(context))) return key
    skip(context, key)
    return null
  }

  /** A build that is not newer than this app, so nothing waits on its download. */
  fun skippedKey(context: Context): String? = preferences(context).getString(SKIPPED_KEY, null)

  fun install(context: Context) {
    val file = readyFile(context)
    check(readyKey(context) != null) { "The update is no longer available." }
    ApkInstall.commit(context, file, "T3 Code", appUpdate = true)
  }

  /** Returns whether to try again later. */
  @Suppress("TooGenericExceptionCaught") // A failed check is retried, never a crash.
  fun fetch(context: Context, onDownload: (ApkDownload?) -> Unit): Boolean = fetching.withLock {
    val pollUrl = preferences(context).getString(POLL_URL, null) ?: return false
    try {
      val build = poll(pollUrl) ?: return false
      val key = build.getString("key")
      if (key == readyKey(context)) {
        stopWatching(context)
        return false
      }
      // The server offers the previous build until the expected one is published, so keep watching.
      if (key == skippedKey(context)) return false
      val partial = File(directory(context), "${key.replace(':', '-')}.part")
      directory(context).listFiles()?.filter { it.name.endsWith(".part") && it != partial }?.forEach(File::delete)
      val download = ApkDownload(URL(URL(pollUrl), build.getString("url")).toString(), partial) { _, _ -> }
      onDownload(download)
      if (!download.run()) return true
      accept(context, key, partial)
      false
    } catch (error: Exception) {
      Log.w("T3AppUpdate", "Could not fetch the app update", error)
      // An expired link is replaced the next time the app connects.
      error is IOException
    } finally {
      onDownload(null)
    }
  }

  fun accept(context: Context, key: String, downloaded: File) {
    if (isNewer(context, downloaded)) {
      check(downloaded.renameTo(readyFile(context))) { "Could not keep the update." }
      preferences(context).edit(commit = true) { putString(READY_KEY, key) }
      stopWatching(context)
      if (!ApkInstall.appVisible) {
        ApkInstall.notifyResult(context, "T3 Code update is ready", "Tap to install.", installIntent(context))
      }
    } else {
      downloaded.delete()
      preferences(context).edit(commit = true) { putString(SKIPPED_KEY, key) }
    }
    onChange?.invoke()
  }

  private fun poll(pollUrl: String): JSONObject? {
    val request = URL(pollUrl).openConnection() as HttpURLConnection
    try {
      request.connectTimeout = 30_000
      request.readTimeout = 30_000
      return when (val status = request.responseCode) {
        HttpURLConnection.HTTP_OK -> JSONObject(request.inputStream.bufferedReader().use { it.readText() })
        HttpURLConnection.HTTP_NO_CONTENT -> null
        in 500..599 -> throw IOException("The server answered $status.")
        else -> error("The server answered $status.")
      }
    } finally {
      request.disconnect()
    }
  }

  private fun skip(context: Context, key: String) {
    readyFile(context).delete()
    preferences(context).edit(commit = true) {
      remove(READY_KEY)
      putString(SKIPPED_KEY, key)
    }
  }

  private fun stopWatching(context: Context) =
    context.getSystemService(JobScheduler::class.java).cancel(WATCH_JOB)

  private fun isNewer(context: Context, apk: File): Boolean {
    val offered = buildTimestamp(apk) ?: return false
    val installed = buildTimestamp(File(context.applicationInfo.sourceDir)) ?: return true
    return offered > installed
  }

  /** The ISO build time that app.config.ts embeds, which orders builds that share a version code. */
  fun buildTimestamp(apk: File): String? = runCatching {
    ZipFile(apk).use { zip ->
      val config = zip.getInputStream(zip.getEntry("assets/app.config")).bufferedReader().readText()
      JSONObject(config).getJSONObject("extra").getString("buildTimestamp")
    }
  }.getOrNull()

  private fun installIntent(context: Context) = PendingIntent.getBroadcast(
    context,
    CHECK_JOB,
    Intent(context, ApkInstallReceiver::class.java).setAction(ACTION_INSTALL_UPDATE),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  )

  private fun preferences(context: Context) =
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

  private fun directory(context: Context) = File(context.filesDir, "app-update").apply { mkdirs() }

  private fun readyFile(context: Context) = File(directory(context), "ready.apk")

  const val ACTION_INSTALL_UPDATE = "expo.modules.t3nativecontrols.INSTALL_APP_UPDATE"
}
