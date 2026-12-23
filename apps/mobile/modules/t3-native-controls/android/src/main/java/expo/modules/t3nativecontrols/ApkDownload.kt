package expo.modules.t3nativecontrols

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val MAX_STALLED_ATTEMPTS = 6
private const val HTTP_RANGE_NOT_SATISFIABLE = 416

/**
 * Downloads one URL to a file, resuming after dropped connections such as a phone moving from
 * Wi-Fi to mobile data. A server that ignores the range restarts the file from zero.
 */
internal class ApkDownload(
  private val url: String,
  private val file: File,
  private val retryDelayMs: Long = 1000,
  private val onProgress: (received: Long, total: Long) -> Unit
) {
  private class Refused(message: String) : Exception(message)

  private val cancelSignal = CountDownLatch(1)
  private val cancelled get() = cancelSignal.count == 0L

  @Volatile private var connection: HttpURLConnection? = null

  fun cancel() {
    cancelSignal.countDown()
    connection?.disconnect()
  }

  /** Returns false when cancelled. */
  fun run(): Boolean {
    var stalled = 0
    while (!cancelled) {
      val before = file.length()
      try {
        attempt(before)
        return !cancelled
      } catch (error: IOException) {
        if (cancelled) return false
        stalled = if (file.length() > before) 0 else stalled + 1
        if (stalled >= MAX_STALLED_ATTEMPTS) throw error
        cancelSignal.await(retryDelayMs shl stalled, TimeUnit.MILLISECONDS)
      }
    }
    return false
  }

  private fun attempt(offset: Long) {
    val request = URL(url).openConnection() as HttpURLConnection
    connection = request
    try {
      request.connectTimeout = 30_000
      request.readTimeout = 60_000
      // Android otherwise asks for gzip and hides the length that progress and resuming need.
      request.setRequestProperty("Accept-Encoding", "identity")
      if (offset > 0) request.setRequestProperty("Range", "bytes=$offset-")
      val status = request.responseCode
      if (status == HTTP_RANGE_NOT_SATISFIABLE) {
        file.delete()
        throw IOException("The download could not be resumed.")
      }
      if (status in 500..599) throw IOException("The server answered $status.")
      if (status !in 200..299) throw Refused("The server answered $status. Try again.")
      val resumed = status == HttpURLConnection.HTTP_PARTIAL
      var received = if (resumed) offset else 0L
      val total = request.contentLengthLong.let { if (it >= 0) received + it else -1L }
      request.inputStream.use { input ->
        FileOutputStream(file, resumed).use { output ->
          val buffer = ByteArray(64 * 1024)
          while (!cancelled) {
            val count = input.read(buffer)
            if (count < 0) break
            output.write(buffer, 0, count)
            received += count
            onProgress(received, total)
          }
        }
      }
      if (!cancelled && total >= 0 && received != total) throw IOException("The download ended early.")
    } finally {
      connection = null
      request.disconnect()
    }
  }
}
