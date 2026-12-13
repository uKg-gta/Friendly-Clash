const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { withAndroidManifest, withDangerousMod, withMainApplication } = require('@expo/config-plugins');

const FILE_PROVIDER_AUTHORITY = '${applicationId}.apkupdater.fileprovider';

const FILE_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
  <cache-path name="apk_updates" path="apk_updates/" />
</paths>
`;

function buildApkUpdaterPackageKt(packageName) {
  return `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ApkUpdaterPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ApkUpdaterModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function buildApkUpdaterModuleKt(packageName) {
  return `package ${packageName}

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class ApkUpdaterModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
  private val executor = Executors.newSingleThreadExecutor()
  private val cancelled = AtomicBoolean(false)
  private val downloading = AtomicBoolean(false)

  override fun getName(): String = "ApkUpdater"

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter compatibility.
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter compatibility.
  }

  @ReactMethod
  fun canRequestPackageInstalls(promise: Promise) {
    val allowed =
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
        reactApplicationContext.packageManager.canRequestPackageInstalls()
    promise.resolve(allowed)
  }

  @ReactMethod
  fun openInstallPermissionSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:\${reactApplicationContext.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(intent)
      }
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("PERMISSION_SETTINGS_ERROR", error.message ?: "Could not open install settings.", error)
    }
  }

  @ReactMethod
  fun cancelDownload() {
    cancelled.set(true)
  }

  @ReactMethod
  fun downloadAndInstall(urlString: String, promise: Promise) {
    if (!urlString.startsWith("https://")) {
      promise.reject("INVALID_URL", "Update URL must use HTTPS.")
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      !reactApplicationContext.packageManager.canRequestPackageInstalls()
    ) {
      try {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:\${reactApplicationContext.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(intent)
        val result = Arguments.createMap().apply { putString("status", "permission_required") }
        promise.resolve(result)
      } catch (error: Exception) {
        promise.reject("PERMISSION_SETTINGS_ERROR", error.message ?: "Allow unknown app installs in Android Settings.", error)
      }
      return
    }

    if (!downloading.compareAndSet(false, true)) {
      promise.reject("ALREADY_DOWNLOADING", "An update download is already in progress.")
      return
    }

    cancelled.set(false)
    executor.execute {
      val updatesDir = File(reactApplicationContext.cacheDir, "apk_updates")
      val targetFile = File(updatesDir, "friendly-clash-update.apk")
      var connection: HttpURLConnection? = null
      try {
        if (!updatesDir.exists()) updatesDir.mkdirs()
        if (targetFile.exists()) targetFile.delete()

        connection = openFollowingHttpsRedirects(urlString)
        val responseCode = connection.responseCode
        if (responseCode !in 200..299) {
          throw IllegalStateException("Download failed with HTTP $responseCode.")
        }

        val totalBytes = connection.contentLengthLong
        var bytesWritten = 0L
        var lastEmitAt = 0L
        val buffer = ByteArray(32 * 1024)

        connection.inputStream.use { input ->
          FileOutputStream(targetFile).use { output ->
            while (true) {
              if (cancelled.get()) {
                output.flush()
                targetFile.delete()
                val result = Arguments.createMap().apply { putString("status", "cancelled") }
                promise.resolve(result)
                return@execute
              }
              val read = input.read(buffer)
              if (read == -1) break
              output.write(buffer, 0, read)
              bytesWritten += read
              val now = System.currentTimeMillis()
              if (now - lastEmitAt >= 120L) {
                lastEmitAt = now
                emitProgress(bytesWritten, totalBytes)
              }
            }
            output.flush()
          }
        }

        emitProgress(bytesWritten, if (totalBytes > 0L) totalBytes else bytesWritten)

        val apkUri = FileProvider.getUriForFile(
          reactApplicationContext,
          "\${reactApplicationContext.packageName}.apkupdater.fileprovider",
          targetFile
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(apkUri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(installIntent)
        val result = Arguments.createMap().apply { putString("status", "installer_opened") }
        promise.resolve(result)
      } catch (error: Exception) {
        if (targetFile.exists()) targetFile.delete()
        promise.reject("UPDATE_DOWNLOAD_FAILED", error.message ?: "Could not download the update.", error)
      } finally {
        connection?.disconnect()
        downloading.set(false)
      }
    }
  }

  private fun openFollowingHttpsRedirects(initialUrl: String): HttpURLConnection {
    var currentUrl = initialUrl
    for (hop in 0 until 6) {
      val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 20_000
        readTimeout = 60_000
        setRequestProperty("User-Agent", "FriendlyClash-Android-Updater")
      }
      val code = conn.responseCode
      if (code == HttpURLConnection.HTTP_MOVED_PERM ||
        code == HttpURLConnection.HTTP_MOVED_TEMP ||
        code == HttpURLConnection.HTTP_SEE_OTHER ||
        code == 307 ||
        code == 308
      ) {
        val location = conn.getHeaderField("Location")
        conn.disconnect()
        if (location.isNullOrBlank()) {
          throw IllegalStateException("Redirect missing Location header.")
        }
        val nextUrl = URL(URL(currentUrl), location).toString()
        if (!nextUrl.startsWith("https://")) {
          throw IllegalStateException("Refusing non-HTTPS redirect.")
        }
        currentUrl = nextUrl
        continue
      }
      return conn
    }
    throw IllegalStateException("Too many redirects while downloading update.")
  }

  private fun emitProgress(bytesWritten: Long, totalBytes: Long) {
    if (!reactApplicationContext.hasActiveReactInstance()) return
    val progress = if (totalBytes > 0L) (bytesWritten.toDouble() / totalBytes.toDouble()).coerceIn(0.0, 1.0) else -1.0
    val payload = Arguments.createMap().apply {
      putDouble("bytesWritten", bytesWritten.toDouble())
      putDouble("totalBytes", totalBytes.toDouble())
      putDouble("progress", progress)
    }
    reactApplicationContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("ApkUpdaterProgress", payload)
  }
}
`;
}

function withApkUpdater(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const permissions = (manifest['uses-permission'] ??= []);
    const installPermission = 'android.permission.REQUEST_INSTALL_PACKAGES';
    if (!permissions.some((item) => item.$?.['android:name'] === installPermission)) {
      permissions.push({ $: { 'android:name': installPermission } });
    }

    const application = manifest.application?.[0];
    if (application) {
      const providers = (application.provider ??= []);
      if (!providers.some((provider) => provider.$?.['android:authorities'] === FILE_PROVIDER_AUTHORITY)) {
        providers.push({
          $: {
            'android:name': 'androidx.core.content.FileProvider',
            'android:authorities': FILE_PROVIDER_AUTHORITY,
            'android:exported': 'false',
            'android:grantUriPermissions': 'true',
          },
          'meta-data': [
            {
              $: {
                'android:name': 'android.support.FILE_PROVIDER_PATHS',
                'android:resource': '@xml/apk_updater_paths',
              },
            },
          ],
        });
      }
    }
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const projectRoot = mod.modRequest.platformProjectRoot;
      const packageName = mod.android?.package ?? 'com.umang.friendlyclash';
      const xmlDir = join(projectRoot, 'app', 'src', 'main', 'res', 'xml');
      mkdirSync(xmlDir, { recursive: true });
      writeFileSync(join(xmlDir, 'apk_updater_paths.xml'), FILE_PATHS_XML, 'utf8');

      const javaDir = join(projectRoot, 'app', 'src', 'main', 'java', ...packageName.split('.'));
      mkdirSync(javaDir, { recursive: true });
      writeFileSync(join(javaDir, 'ApkUpdaterModule.kt'), buildApkUpdaterModuleKt(packageName), 'utf8');
      writeFileSync(join(javaDir, 'ApkUpdaterPackage.kt'), buildApkUpdaterPackageKt(packageName), 'utf8');
      return mod;
    },
  ]);

  config = withMainApplication(config, (mod) => {
    const contents = mod.modResults.contents;
    if (!contents.includes('ApkUpdaterPackage()')) {
      const anchor = 'PackageList(this).packages.apply {';
      if (contents.includes(anchor)) {
        mod.modResults.contents = contents.replace(anchor, `${anchor}\n          add(ApkUpdaterPackage())`);
      }
    }
    return mod;
  });

  return config;
}

module.exports = withApkUpdater;
