package app.lifeora.usage

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Reads how long apps were on screen and when the phone was in use. Android gives this only after the person allows "usage access" in Settings. */
class UsageModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("LifeoraUsage")

    Function("hasAccess") { hasAccess() }

    Function("openSettings") {
      context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    AsyncFunction("read") { from: Double, to: Double -> read(from.toLong(), to.toLong()) }
  }

  private fun hasAccess(): Boolean {
    val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    } else {
      @Suppress("DEPRECATION")
      ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
    }
    return mode == AppOpsManager.MODE_ALLOWED
  }

  private fun read(from: Long, to: Long): Map<String, Any> {
    if (!hasAccess()) return mapOf("apps" to emptyList<Any>(), "spans" to emptyList<Any>())
    val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val events = manager.queryEvents(from, to)
    val event = UsageEvents.Event()
    val total = HashMap<String, Long>()
    val spans = ArrayList<Map<String, Double>>()
    var current: String? = null
    var since = 0L
    var unlocked = 0L

    fun closeApp(at: Long) {
      current?.let { total[it] = (total[it] ?: 0L) + (at - since) }
      current = null
    }
    fun closeSpan(at: Long) {
      if (unlocked > 0L && at > unlocked) spans.add(mapOf("from" to unlocked.toDouble(), "to" to at.toDouble()))
      unlocked = 0L
    }

    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      val at = event.timeStamp
      when (event.eventType) {
        // The same number is used for "moved to front" before Android 10 and "activity resumed" after it.
        UsageEvents.Event.MOVE_TO_FOREGROUND -> {
          closeApp(at)
          current = event.packageName
          since = at
          if (unlocked == 0L) unlocked = at
        }
        UsageEvents.Event.MOVE_TO_BACKGROUND -> if (event.packageName == current) closeApp(at)
        // Screen off, lock screen shown, or the phone was shut down.
        16, 17, 26 -> {
          closeApp(at)
          closeSpan(at)
        }
      }
    }
    val end = minOf(to, System.currentTimeMillis())
    closeApp(end)
    closeSpan(end)

    val packages = context.packageManager
    val apps = total.filter { it.value >= 60_000L }.map { (name, ms) ->
      val label = try {
        packages.getApplicationLabel(packages.getApplicationInfo(name, 0)).toString()
      } catch (e: Exception) {
        name.substringAfterLast('.')
      }
      mapOf("pkg" to name, "name" to label, "minutes" to (ms / 60_000L).toDouble())
    }
    return mapOf("apps" to apps, "spans" to spans)
  }
}
