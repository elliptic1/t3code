package expo.modules.t3nativecontrols

import android.app.Application
import android.app.NotificationManager
import android.app.job.JobScheduler
import java.io.File
import java.net.ServerSocket
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class AppUpdateTest {
  @get:Rule val folder = TemporaryFolder()
  private lateinit var context: Application
  private lateinit var notifications: NotificationManager

  @Before
  fun setup() {
    context = RuntimeEnvironment.getApplication()
    notifications = context.getSystemService(NotificationManager::class.java)
    ApkInstall.onAppHidden()
    install("2026-12-21T23:20:00.000Z")
  }

  private fun apk(name: String, builtAt: String) = File(folder.root, name).also { file ->
    ZipOutputStream(file.outputStream()).use { zip ->
      zip.putNextEntry(ZipEntry("assets/app.config"))
      zip.write("""{"extra":{"buildTimestamp":"$builtAt"}}""".toByteArray())
      zip.closeEntry()
    }
  }

  private fun install(builtAt: String) {
    context.applicationInfo.sourceDir = apk("installed.apk", builtAt).path
  }

  @Test
  fun `a newer build waits with a notification until the app catches up with it`() {
    AppUpdate.accept(context, "a:0", apk("a.apk", "2026-12-22T21:17:19.029Z"))
    assertEquals("a:0", AppUpdate.readyKey(context))
    assertEquals(1, notifications.activeNotifications.size)

    install("2026-12-22T21:17:19.029Z")
    assertNull(AppUpdate.readyKey(context))
    assertEquals("a:0", AppUpdate.skippedKey(context))
  }

  @Test
  fun `watching outlasts the previous build and ends with the next one`() {
    AppUpdate.accept(context, "old:0", apk("old.apk", "2026-12-14T09:00:00.000Z"))
    val next = apk("next.apk", "2026-12-22T21:17:19.029Z").readBytes()
    val jobs = context.getSystemService(JobScheduler::class.java)
    ServerSocket(0).use { server ->
      val url = "http://127.0.0.1:${server.localPort}/poll"
      val worker = thread {
        listOf(offer("old:0"), offer("new:0"), next).forEach { body ->
          server.accept().use { socket ->
            val reader = socket.getInputStream().bufferedReader()
            generateSequence { reader.readLine() }.takeWhile { it.isNotEmpty() }.count()
            socket.getOutputStream().run {
              write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
              write(body)
              flush()
            }
          }
        }
      }
      AppUpdate.watch(context, url, expected = true)
      assertFalse(AppUpdate.fetch(context) {})
      assertEquals(2, jobs.allPendingJobs.size)

      assertFalse(AppUpdate.fetch(context) {})
      worker.join()
      assertEquals("new:0", AppUpdate.readyKey(context))
      assertEquals(1, jobs.allPendingJobs.size)
    }
  }

  private fun offer(key: String) = """{"key":"$key","url":"/download"}""".toByteArray()

  @Test
  fun `an older build is never offered`() {
    AppUpdate.accept(context, "b:0", apk("b.apk", "2026-12-14T09:00:00.000Z"))
    assertNull(AppUpdate.readyKey(context))
    assertEquals("b:0", AppUpdate.skippedKey(context))
    assertEquals(0, notifications.activeNotifications.size)
  }
}
