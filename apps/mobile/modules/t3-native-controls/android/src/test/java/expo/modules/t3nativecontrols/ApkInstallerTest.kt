package expo.modules.t3nativecontrols

import android.app.Application
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageInstaller
import java.io.File
import java.net.ServerSocket
import kotlin.concurrent.thread
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class ApkInstallerTest {
  @get:Rule val folder = TemporaryFolder()
  private lateinit var context: Application
  private lateinit var notifications: NotificationManager

  @Before
  fun setup() {
    context = RuntimeEnvironment.getApplication()
    notifications = context.getSystemService(NotificationManager::class.java)
    ApkInstall.onAppHidden()
  }

  private fun confirmationNeeded(sessionId: Int) = Intent()
    .putExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_PENDING_USER_ACTION)
    .putExtra(PackageInstaller.EXTRA_SESSION_ID, sessionId)
    .putExtra(Intent.EXTRA_INTENT, Intent("confirm"))
    .putExtra("name", "App.apk")

  private fun createSession() = context.packageManager.packageInstaller.createSession(
    PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
  )

  @Test
  fun `a hidden app offers the confirmation in a notification and opens it once on return`() {
    ApkInstall.onStatus(context, confirmationNeeded(createSession()))
    assertNull(shadowOf(context).nextStartedActivity)
    assertEquals(1, notifications.activeNotifications.size)

    ApkInstall.onAppVisible(context)
    assertEquals("confirm", shadowOf(context).nextStartedActivity.action)
    assertEquals(0, notifications.activeNotifications.size)

    ApkInstall.onAppVisible(context)
    assertNull(shadowOf(context).nextStartedActivity)
  }

  @Test
  fun `returning does not reopen a session already settled from the notification`() {
    val sessionId = createSession()
    ApkInstall.onStatus(context, confirmationNeeded(sessionId))
    context.packageManager.packageInstaller.abandonSession(sessionId)
    ApkInstall.onAppVisible(context)
    assertNull(shadowOf(context).nextStartedActivity)
  }

  @Test
  fun `a dropped download resumes where it stopped`() {
    assertDownloadSurvivesDrop(serverHonorsRange = true)
  }

  @Test
  fun `a dropped download restarts when the server ignores ranges`() {
    assertDownloadSurvivesDrop(serverHonorsRange = false)
  }

  private fun assertDownloadSurvivesDrop(serverHonorsRange: Boolean) {
    val bytes = ByteArray(200_000) { (it % 251).toByte() }
    val requests = mutableListOf<String>()
    ServerSocket(0).use { server ->
      val worker = thread {
        repeat(2) { attempt ->
          server.accept().use { socket ->
            val reader = socket.getInputStream().bufferedReader()
            val head = generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.toList()
            requests += head.firstOrNull { it.startsWith("Range:") } ?: "none"
            val offset = head.firstNotNullOfOrNull {
              Regex("Range: bytes=(\\d+)-").matchEntire(it)?.groupValues?.get(1)?.toInt()
            }?.takeIf { serverHonorsRange } ?: 0
            val body = bytes.copyOfRange(offset, bytes.size)
            val status = if (offset > 0) "206 Partial Content" else "200 OK"
            val output = socket.getOutputStream()
            output.write("HTTP/1.1 $status\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
            output.write(body, 0, if (attempt == 0) 80_000 else body.size)
            output.flush()
          }
        }
      }
      val file = File(folder.root, "base.apk")
      val url = "http://127.0.0.1:${server.localPort}/app.apk"
      assertTrue(ApkDownload(url, file, retryDelayMs = 0, onProgress = { _, _ -> }).run())
      worker.join()
      assertArrayEquals(bytes, file.readBytes())
      assertEquals(listOf("none", "Range: bytes=80000-"), requests)
    }
  }
}
