package com.orbit.sandbox

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileDescriptor
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.nio.file.Files
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger

private const val DEFAULT_CALL_TIMEOUT_MS = 15_000L
private const val DESCRIBE_TIMEOUT_MS = 5_000L
private const val VALIDATE_TIMEOUT_MS = 8_000L
private const val AUTHORIZE_TIMEOUT_MS = 30_000L
private const val READ_FILE_TIMEOUT_MS = 30_000L
private const val SERVICE_IDLE_TIMEOUT_MS = 30_000L
private const val DEFAULT_MAX_FILE_BYTES = 256L * 1024L

/**
 * Expo Modules API bridge and Android platform boundary.
 *
 * Rust inside [OrbitSandboxService] makes every policy, manifest, permission,
 * approval, path and network decision. Kotlin performs no policy evaluation and
 * no code execution. It only forwards validation calls and, after an explicit
 * Rust `allow` for `file.read`, performs a bounded read from the app-private
 * files directory with canonical-path, symlink, regular-file and size checks.
 */
class OrbitMobileSandboxModule : Module() {
  private sealed interface PendingCall {
    fun resolve(response: String)
    fun reject(code: String, message: String?, cause: Throwable? = null)

    class Expo(private val promise: Promise) : PendingCall {
      override fun resolve(response: String) {
        promise.resolve(response)
      }

      override fun reject(code: String, message: String?, cause: Throwable?) {
        promise.reject(code, message, cause)
      }
    }

    class Callback(
      private val onResponse: (String) -> Unit,
      private val onError: (String, String) -> Unit,
    ) : PendingCall {
      override fun resolve(response: String) {
        onResponse(response)
      }

      override fun reject(code: String, message: String?, cause: Throwable?) {
        onError(code, message ?: code)
      }
    }
  }

  /** One in-flight request. Only the bridge thread mutates [timeout]. */
  private class Call(val pending: PendingCall) {
    var timeout: Runnable? = null
  }

  // Every piece of bridge state below is owned by this one thread: JSON parsing,
  // timeout scheduling, replies and binding transitions are all serialized here,
  // so nothing blocks the app main thread and no global lock is needed.
  private val bridgeThread = HandlerThread("OrbitSandboxBridge").apply { start() }
  private val bridgeHandler = Handler(bridgeThread.looper) { message ->
    handleReply(message)
    true
  }
  private val pendingCalls = ConcurrentHashMap<String, Call>()
  private val waiters = ConcurrentLinkedQueue<(Messenger) -> Unit>()
  private val sequence = AtomicInteger(0)

  @Volatile private var messenger: Messenger? = null
  @Volatile private var connection: ServiceConnection? = null
  private var boundContext: Context? = null

  private val idleUnbind = Runnable {
    if (pendingCalls.isEmpty()) {
      releaseConnection()
    }
  }
  private val replyMessenger = Messenger(bridgeHandler)

  override fun definition() = ModuleDefinition {
    Name("OrbitMobileSandbox")

    AsyncFunction("describe") { promise: Promise ->
      enqueue("describe", PendingCall.Expo(promise)) { JSONObject() }
    }

    AsyncFunction("validateManifest") { manifestJson: String, promise: Promise ->
      enqueue("validateManifest", PendingCall.Expo(promise)) {
        JSONObject().put("manifest", JSONObject(manifestJson))
      }
    }

    AsyncFunction("checkPermission") { requestJson: String, promise: Promise ->
      enqueue("checkPermission", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("validatePath") { requestJson: String, promise: Promise ->
      enqueue("validatePath", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("validateNetwork") { requestJson: String, promise: Promise ->
      enqueue("validateNetwork", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("validateRequest") { requestJson: String, promise: Promise ->
      enqueue("validateRequest", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("authorizeOperation") { requestJson: String, promise: Promise ->
      enqueue("authorizeOperation", PendingCall.Expo(promise)) { JSONObject(requestJson) }
    }

    AsyncFunction("readFile") { requestJson: String, promise: Promise ->
      if (!bridgeHandler.post { readFileOnBridge(requestJson, promise) }) {
        promise.reject(
          "SANDBOX_SHUT_DOWN",
          "Sandbox was shut down before the call started.",
          null,
        )
      }
    }

    AsyncFunction("shutdown") { promise: Promise ->
      shutdownInternal {
        promise.resolve(JSONObject().put("shutdown", true).toString())
      }
    }

    OnDestroy {
      shutdownInternal()
      bridgeThread.quitSafely()
    }
  }

  /**
   * Parses the request and registers the call on the bridge thread. Parsing runs
   * there too, so a malformed payload never touches the app main thread.
   */
  private fun enqueue(
    method: String,
    pending: PendingCall,
    timeoutMs: Long = timeoutFor(method),
    params: () -> JSONObject,
  ) {
    val posted = bridgeHandler.post {
      val parsed = try {
        params()
      } catch (error: Exception) {
        pending.reject("SANDBOX_INVALID_JSON", error.message, error)
        return@post
      }
      startCall(method, parsed, pending, timeoutMs)
    }
    if (!posted) {
      pending.reject("SANDBOX_SHUT_DOWN", "Sandbox was shut down before the call started.")
    }
  }

  private fun startCall(
    method: String,
    params: JSONObject,
    pending: PendingCall,
    timeoutMs: Long,
  ) {
    val id = "rn-${sequence.incrementAndGet()}"
    val envelope = JSONObject()
      .put("id", id)
      .put("method", method)
      .put("params", params)
      .toString()

    val call = Call(pending)
    pendingCalls[id] = call
    val timeout = Runnable {
      fail(id, "SANDBOX_TIMEOUT", "Sandbox service did not respond in time.")
    }
    call.timeout = timeout
    bridgeHandler.postDelayed(timeout, timeoutMs)
    bridgeHandler.removeCallbacks(idleUnbind)

    sendOrQueue(id, envelope)
  }

  /** Short budgets for pure policy queries, longer ones where approval or IO is involved. */
  private fun timeoutFor(method: String): Long = when (method) {
    "describe" -> DESCRIBE_TIMEOUT_MS
    "validateManifest",
    "checkPermission",
    "validatePath",
    "validateNetwork",
    "validateRequest" -> VALIDATE_TIMEOUT_MS
    "authorizeOperation" -> AUTHORIZE_TIMEOUT_MS
    else -> DEFAULT_CALL_TIMEOUT_MS
  }

  private fun sendOrQueue(id: String, envelope: String) {
    val current = messenger
    if (current != null) {
      send(current, id, envelope)
      return
    }

    val context = appContext.reactContext?.applicationContext
    if (context == null) {
      fail(id, "SANDBOX_UNAVAILABLE", "No Android context is available.")
      return
    }

    if (connection == null) {
      val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
          val self = this
          bridgeHandler.post {
            if (connection !== self) return@post

            if (service == null) {
              releaseConnection()
              rejectAll("SANDBOX_BIND_FAILED", "Sandbox service binder was null.")
              return@post
            }

            val boundMessenger = Messenger(service)
            messenger = boundMessenger
            while (true) {
              val waiter = waiters.poll() ?: break
              waiter(boundMessenger)
            }
          }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
          // The binding itself stays alive and Android reconnects it because of
          // BIND_AUTO_CREATE. Keep `connection` so the next call does not create a
          // second, leaked binding; only the dead messenger is dropped. The idle
          // timer releases the binding later if nothing else arrives.
          val self = this
          if (connection === self) {
            messenger = null
          }
          bridgeHandler.post {
            if (connection !== self) return@post
            rejectAll("SANDBOX_DISCONNECTED", "Sandbox service disconnected.")
          }
        }

        override fun onBindingDied(name: ComponentName?) {
          val self = this
          if (connection === self) {
            messenger = null
          }
          bridgeHandler.post {
            if (connection !== self) return@post
            releaseConnection()
            rejectAll("SANDBOX_BIND_FAILED", "Sandbox service binding died.")
          }
        }

        override fun onNullBinding(name: ComponentName?) {
          val self = this
          if (connection === self) {
            messenger = null
          }
          bridgeHandler.post {
            if (connection !== self) return@post
            releaseConnection()
            rejectAll("SANDBOX_BIND_FAILED", "Sandbox service returned no binder.")
          }
        }
      }

      connection = serviceConnection
      boundContext = context
      val bound = context.bindService(
        Intent(context, OrbitSandboxService::class.java),
        serviceConnection,
        Context.BIND_AUTO_CREATE,
      )
      if (!bound) {
        releaseConnection()
        rejectAll("SANDBOX_BIND_FAILED", "Unable to bind sandbox service.")
        return
      }
    }

    waiters.add { service ->
      // The call may already have timed out or been rejected while it was queued.
      if (pendingCalls.containsKey(id)) {
        send(service, id, envelope)
      }
    }
  }

  private fun send(service: Messenger, id: String, envelope: String) {
    val message = Message.obtain(null, SandboxProtocol.MESSAGE_CALL).apply {
      data.putString(SandboxProtocol.KEY_REQUEST, envelope)
      replyTo = replyMessenger
    }
    try {
      service.send(message)
    } catch (error: Exception) {
      fail(id, "SANDBOX_SEND_FAILED", error.message ?: "Unable to send sandbox request")
    }
  }

  private fun handleReply(message: Message) {
    val response = message.data?.getString(SandboxProtocol.KEY_RESPONSE) ?: return
    val id = runCatching { JSONObject(response).optString("id") }.getOrDefault("")
    succeed(id, response)
  }

  private fun succeed(id: String, response: String) {
    val call = pendingCalls.remove(id) ?: return
    call.timeout?.let(bridgeHandler::removeCallbacks)
    call.pending.resolve(response)
    scheduleIdleUnbind()
  }

  private fun fail(id: String, code: String, message: String) {
    val call = pendingCalls.remove(id) ?: return
    call.timeout?.let(bridgeHandler::removeCallbacks)
    call.pending.reject(code, message)
    scheduleIdleUnbind()
  }

  private fun rejectAll(code: String, message: String) {
    for (id in pendingCalls.keys.toList()) {
      fail(id, code, message)
    }
    waiters.clear()
    scheduleIdleUnbind()
  }

  /** Keeps the binding warm across a burst of calls, then releases it. */
  private fun scheduleIdleUnbind() {
    if (pendingCalls.isNotEmpty() || connection == null) return
    bridgeHandler.removeCallbacks(idleUnbind)
    bridgeHandler.postDelayed(idleUnbind, SERVICE_IDLE_TIMEOUT_MS)
  }

  /** Unbinds the service (if bound) and forgets the connection and messenger. */
  private fun releaseConnection() {
    bridgeHandler.removeCallbacks(idleUnbind)
    // Prefer the context captured at bind time: the React context may already be
    // gone during teardown, and skipping unbind there would leak the binding.
    val context = boundContext ?: appContext.reactContext?.applicationContext
    val serviceConnection = connection
    connection = null
    messenger = null
    boundContext = null
    waiters.clear()
    if (context != null && serviceConnection != null) {
      runCatching { context.unbindService(serviceConnection) }
    }
  }

  private fun shutdownInternal(onDone: (() -> Unit)? = null) {
    val task = Runnable {
      releaseConnection()
      rejectAll("SANDBOX_SHUT_DOWN", "Sandbox was shut down before the call completed.")
      onDone?.invoke()
    }
    if (!bridgeHandler.post(task)) {
      onDone?.invoke()
    }
  }

  private fun readFileOnBridge(rawRequest: String, promise: Promise) {
    val request = try {
      JSONObject(rawRequest)
    } catch (error: Exception) {
      promise.reject("SANDBOX_INVALID_JSON", error.message, error)
      return
    }

    val manifest = request.optJSONObject("manifest")
    if (manifest == null) {
      promise.reject("SANDBOX_INVALID_REQUEST", "readFile requires a manifest object.", null)
      return
    }

    val pluginId = request.optString("pluginId")
    val manifestPluginId = manifest.optString("pluginId")

    if (pluginId.isNotEmpty() && pluginId != manifestPluginId) {
      promise.reject(
        "SANDBOX_PLUGIN_MISMATCH",
        "The request pluginId does not match the manifest.",
        null,
      )
      return
    }

    val path = request.optString("path")

    if (path.isEmpty()) {
      promise.reject("SANDBOX_INVALID_REQUEST", "readFile requires a path.", null)
      return
    }

    val granted = request.optJSONArray("grantedPermissions") ?: JSONArray()
    val params = JSONObject()
      .put("manifest", manifest)
      .put("operation", "file.read")
      .put("grantedPermissions", granted)
      .put("resource", JSONObject().put("path", path))

    // Forward approval evidence unchanged. Rust binds it to `resource` and
    // rejects a grant for any other path; Kotlin never rewrites that binding.
    request.optJSONObject("approval")?.let { params.put("approval", it) }

    startCall(
      "authorizeOperation",
      params,
      PendingCall.Callback(
        onResponse = { response -> completeReadFile(response, request, promise) },
        onError = { code, message -> promise.reject(code, message, null) },
      ),
      READ_FILE_TIMEOUT_MS,
    )
  }

  private fun completeReadFile(response: String, request: JSONObject, promise: Promise) {
    val started = System.currentTimeMillis()
    val envelope = runCatching { JSONObject(response) }.getOrElse { error ->
      promise.reject("SANDBOX_INVALID_RESPONSE", error.message, error)
      return
    }

    if (!envelope.optBoolean("ok", false)) {
      val error = envelope.optJSONObject("error")
      promise.reject(
        error?.optString("code") ?: "SANDBOX_POLICY_FAILED",
        error?.optString("message") ?: "Sandbox policy call failed.",
        null,
      )
      return
    }

    val decision = envelope.optJSONObject("result")

    if (decision == null) {
      promise.reject("SANDBOX_INVALID_RESPONSE", "Sandbox policy returned no decision.", null)
      return
    }

    if (decision.optString("decision") != "allow") {
      promise.resolve(response)
      return
    }

    val normalizedPath = decision.optString("normalizedResource")
    if (normalizedPath.isEmpty()) {
      promise.reject(
        "SANDBOX_INVALID_RESPONSE",
        "Sandbox allowed a read without an authorized resource.",
        null,
      )
      return
    }

    val limits = decision.optJSONObject("limits")
    val maxFileBytes = limits?.optLong("maxFileBytes", DEFAULT_MAX_FILE_BYTES)
      ?: DEFAULT_MAX_FILE_BYTES
    val audit = decision.optJSONObject("audit")

    try {
      val root = appContext.reactContext?.applicationContext?.filesDir
        ?: throw ReadDenied("sandbox_unavailable", "No app-private files directory is available.")

      val bytes = readSandboxFile(root, normalizedPath, maxFileBytes)

      if (bytes.any { it == 0.toByte() }) {
        throw ReadDenied("binary_file", "Binary files are not readable through the sandbox.")
      }

      val content = try {
        Charsets.UTF_8.newDecoder()
          .onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT)
          .decode(ByteBuffer.wrap(bytes))
          .toString()
      } catch (error: Exception) {
        throw ReadDenied("invalid_encoding", "The file is not valid UTF-8 text.")
      }

      val result = JSONObject(decision.toString())
        .put("decision", "allow")
        .put("operation", "file.read")
        .put("path", normalizedPath)
        .put("content", content)
        .put("bytesRead", bytes.size)
        .put("reason", "Permission, approval and path policy allowed the read.")
        .put("reasonCode", "allowed")
        .put(
          "audit",
          auditFor(
            audit,
            request.optString("pluginId", ""),
            "file.read",
            "allow",
            "allowed",
            "files.read",
            normalizedPath,
            bytes.size,
            started,
          ),
        )

      promise.resolve(
        JSONObject()
          .put("id", envelope.optString("id"))
          .put("ok", true)
          .put("result", result)
          .toString(),
      )
    } catch (error: ReadDenied) {
      promise.resolve(
        deniedReadResponse(
          envelope,
          decision,
          request,
          error.code,
          error.message ?: error.code,
          started,
        ),
      )
    } catch (error: Exception) {
      promise.resolve(
        deniedReadResponse(
          envelope,
          decision,
          request,
          "read_failed",
          error.message ?: "The bounded file read failed.",
          started,
        ),
      )
    }
  }

  private fun deniedReadResponse(
    envelope: JSONObject,
    decision: JSONObject,
    request: JSONObject,
    code: String,
    message: String,
    started: Long,
  ): String {
    val normalizedPath = decision.optString("normalizedResource").takeIf { it.isNotEmpty() }
    val audit = decision.optJSONObject("audit")
    val result = JSONObject(decision.toString())
      .put("decision", "deny")
      .put("operation", "file.read")
      .put("normalizedResource", normalizedPath ?: JSONObject.NULL)
      .put("reason", message)
      .put("reasonCode", code)
      .put(
        "audit",
        auditFor(
          audit,
          request.optString("pluginId", ""),
          "file.read",
          "deny",
          code,
          "files.read",
          normalizedPath,
          0,
          started,
        ),
      )

    return JSONObject()
      .put("id", envelope.optString("id"))
      .put("ok", true)
      .put("result", result)
      .toString()
  }

  private fun auditFor(
    original: JSONObject?,
    pluginId: String,
    operation: String,
    decision: String,
    reasonCode: String,
    permission: String?,
    resource: String?,
    bytes: Int,
    started: Long,
  ): JSONObject {
    val now = System.currentTimeMillis()
    return JSONObject()
      .put("id", original?.optString("id", "")?.takeIf { it.isNotEmpty() } ?: "audit-$now")
      .put("at", original?.optLong("at", now) ?: now)
      .put("pluginId", pluginId)
      .put("operation", operation)
      .put("decision", decision)
      .put("reasonCode", reasonCode)
      .put("permission", permission ?: JSONObject.NULL)
      .put("resourceHash", resource?.let { fnv1a64(it) } ?: JSONObject.NULL)
      .put("bytes", bytes)
      .put(
        "durationMs",
        (original?.optLong("durationMs", 0) ?: 0) + (System.currentTimeMillis() - started),
      )
      .put("policyVersion", original?.optInt("policyVersion", 3) ?: 3)
      .put(
        "requestId",
        original?.optString("requestId", "")?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL,
      )
  }

  private fun containsSymlink(root: File, relativePath: String): Boolean {
    var current = root

    for (segment in relativePath.split('/')) {
      if (segment.isEmpty()) continue
      current = File(current, segment)
      if (Files.isSymbolicLink(current.toPath())) {
        return true
      }
    }

    return false
  }

  /**
   * Opens [relativePath] under [root] exactly once and validates the opened
   * descriptor rather than the path string: no symlink on the final component,
   * regular file, size cap, and canonical containment of the inode that will be
   * read. Swapping a path component between a check and the read can no longer
   * redirect the read outside the sandbox root.
   */
  private fun readSandboxFile(root: File, relativePath: String, maxBytes: Long): ByteArray {
    val rootCanonical = root.canonicalFile
    val target = File(root, relativePath)

    if (containsSymlink(root, relativePath)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    // Identity of the path as listed WITHOUT following its final component.
    val listed = try {
      Os.lstat(target.path)
    } catch (error: ErrnoException) {
      throw when (error.errno) {
        OsConstants.ENOENT, OsConstants.ENOTDIR ->
          ReadDenied("file_not_found", "The requested file does not exist.")
        else -> ReadDenied("read_failed", error.message ?: "Unable to inspect the sandbox file.")
      }
    }

    if (OsConstants.S_ISLNK(listed.st_mode)) {
      throw ReadDenied("symlink_not_allowed", "Symlinks are not allowed in sandbox paths.")
    }

    ParcelFileDescriptor.open(target, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      val stat = Os.fstat(descriptor.fileDescriptor)

      // The opened inode must be the one just listed: a path swapped between
      // the check and the open is denied here.
      if (stat.st_dev != listed.st_dev || stat.st_ino != listed.st_ino) {
        throw ReadDenied("path_escape", "The file changed while it was being opened.")
      }

      // /proc/self/fd names the file actually opened, every component resolved.
      val openedPath = Os.readlink("/proc/self/fd/${descriptor.fd}")
      val rootPath = rootCanonical.path

      if (openedPath != rootPath && !openedPath.startsWith(rootPath + File.separator)) {
        throw ReadDenied("path_escape", "The resolved path is outside the sandbox root.")
      }

      if (!OsConstants.S_ISREG(stat.st_mode)) {
        throw ReadDenied("not_a_regular_file", "Only regular files can be read.")
      }

      if (stat.st_size > maxBytes) {
        throw ReadDenied(
          "file_too_large",
          "The file is ${stat.st_size} bytes; the limit is $maxBytes.",
        )
      }

      return readBounded(descriptor.fileDescriptor, maxBytes)
    }
  }

  private fun readBounded(fd: FileDescriptor, maxBytes: Long): ByteArray {
    val output = ByteArrayOutputStream()
    val chunk = ByteArray(8 * 1024)
    var total = 0L

    while (true) {
      val read = try {
        Os.read(fd, chunk, 0, chunk.size)
      } catch (_: InterruptedException) {
        // EINTR: the read did not consume anything, so retry.
        continue
      }
      if (read <= 0) break
      total += read
      if (total > maxBytes) {
        throw ReadDenied(
          "file_too_large",
          "The file exceeded the $maxBytes byte read limit.",
        )
      }
      output.write(chunk, 0, read)
    }

    return output.toByteArray()
  }

  /** Matches the Rust core's FNV-1a64 so host and native audit hashes agree. */
  private fun fnv1a64(value: String): String {
    var hash = 0xCBF29CE484222325uL
    for (byte in value.toByteArray(Charsets.UTF_8)) {
      hash = (hash xor byte.toUByte().toULong()) * 0x100000001B3uL
    }
    return "%016x".format(hash.toLong())
  }

  private class ReadDenied(val code: String, message: String) : Exception(message)
}
